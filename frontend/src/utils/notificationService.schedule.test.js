/* Phase reminders must announce exactly the phase the Phase Predictor/Dashboard shows for the next local day. */
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } }));

const mockPending = new Map();
const mockState = { permission: 'granted' };
jest.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: mockState.permission }),
    // Like iOS: schedule.at comes back as an ISO string
    getPending: async () => ({ notifications: [...mockPending.values()].map(n => ({ ...n, schedule: n.schedule && { at: new Date(n.schedule.at).toISOString() } })) }),
    cancel: async ({ notifications }) => notifications.forEach(n => mockPending.delete(n.id)),
    schedule: async ({ notifications }) => notifications.forEach(n => mockPending.set(n.id, n)),
    registerActionTypes: async () => {},
    addListener: async () => ({ remove: () => {} }),
  },
}));

const { scheduleNativeNotifications, cancelAllScheduled } = require('./notificationService');
const { LocalStorage } = require('./localStorageManager');
const { getPhaseInfo, calculateCycleDay, parseDateLocal, toLocalDateString, predictNextPeriod, recalculateCycleLengths, calculateStatistics } = require('./cycleCalculations');
const currentAvg = () => calculateStatistics(recalculateCycleLengths(LocalStorage.getCycleHistory())).ewma_length;

const PHASE_IDS = [101, 102, 103, 104, 105];
const TITLE_TO_KEY = {
  'Follicular phase tomorrow': 'Follicular', 'Ovulation phase tomorrow': 'Ovulation',
  'Luteal phase tomorrow': 'Early Luteal', 'PMS phase tomorrow': 'Late Luteal/PMS',
  'Period likely starting tomorrow': 'Menstrual',
};

const daysAgo = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return toLocalDateString(d); };
const addDays = (s, n) => { const d = parseDateLocal(s); d.setDate(d.getDate() + n); return toLocalDateString(d); };

// History of completed cycles of `len` days ending with a current cycle that began `startDaysAgo` days ago
const setup = ({ len, mLen = 5, startDaysAgo = 0, cycles = 3, settings }) => {
  localStorage.clear();
  localStorage.setItem('user', JSON.stringify({ id: 'u-test' }));
  LocalStorage.setUser('u-test');
  const current = daysAgo(startDaysAgo);
  const history = [];
  for (let i = cycles; i >= 1; i--) history.push({ id: `c${i}`, cycle_start_date: addDays(current, -len * i), cycle_length: null });
  history.push({ id: 'c0', cycle_start_date: current, cycle_length: null, status: 'current' });
  LocalStorage.saveCycleHistory(history);
  LocalStorage.savePartnerProfile({ partnerName: 'Sam', cycleStartDate: current });
  LocalStorage.saveCycleSettings({ menstrualLength: mLen, lutealConstant: 11 }); // saved custom luteal must be ignored
  if (settings) LocalStorage.saveNotificationSettings(settings);
  return current;
};

const phaseOn = (start, dateStr, len, mLen) => {
  const day = Math.round((parseDateLocal(dateStr) - parseDateLocal(start)) / 86400000) + 1;
  return { day, phase: getPhaseInfo(day, len, mLen, 14).phase };
};

beforeEach(() => { mockPending.clear(); mockState.permission = 'granted'; });

describe(`phase reminders match predictor (TZ=${process.env.TZ})`, () => {
  test.each([[21, 3], [24, 5], [28, 5], [28, 7], [32, 4], [35, 6], [45, 5]])('cycle %i days, bleeding %i', async (len, mLen) => {
    const start = setup({ len, mLen, startDaysAgo: 0 });
    await scheduleNativeNotifications();
    const reminders = PHASE_IDS.map(id => mockPending.get(id)).filter(Boolean);
    expect(reminders.length).toBe(5);
    for (const n of reminders) {
      const at = new Date(n.schedule.at);
      expect(at.getHours()).toBe(9);
      const tomorrow = addDays(toLocalDateString(at), 1);
      const announced = TITLE_TO_KEY[n.title];
      const next = phaseOn(start, tomorrow, len, mLen);
      const today = phaseOn(start, toLocalDateString(at), len, mLen);
      if (announced === 'Menstrual') {
        expect(tomorrow).toBe(predictNextPeriod(start, len).next_period_date);
      } else {
        expect(next.phase).toBe(announced);
        expect(today.phase).not.toBe(announced); // it really is a transition
      }
    }
  });

  test('mid-cycle (in Ovulation) only future transitions are scheduled, none announce PMS early', async () => {
    const start = setup({ len: 28, startDaysAgo: 13 });
    expect(getPhaseInfo(calculateCycleDay(start), 28, 5, 14).phase).toBe('Ovulation');
    await scheduleNativeNotifications();
    const pms = mockPending.get(104);
    const fireDay = phaseOn(start, toLocalDateString(new Date(pms.schedule.at)), 28, 5);
    expect(fireDay.phase).toBe('Early Luteal'); // PMS reminder fires on the last Luteal day, never during Ovulation
    expect(mockPending.has(101)).toBe(false); // past transitions not scheduled
    expect(mockPending.has(102)).toBe(false);
  });

  test('editing history after scheduling replaces the old schedule', async () => {
    setup({ len: 28, startDaysAgo: 20 });
    await scheduleNativeNotifications();
    const oldPms = mockPending.get(104)?.schedule.at;
    const newStart = daysAgo(2);
    LocalStorage.addCycleEntry({ cycle_start_date: newStart, cycle_length: null, status: 'current' }); // early period, profile not yet synced
    await scheduleNativeNotifications();
    const pms = mockPending.get(104);
    expect(pms.schedule.at).not.toEqual(oldPms);
    expect(phaseOn(newStart, addDays(toLocalDateString(new Date(pms.schedule.at)), 1), currentAvg(), 5).phase).toBe('Late Luteal/PMS');
  });

  test('bleeding duration change reschedules Follicular reminder', async () => {
    const start = setup({ len: 28, mLen: 5 });
    await scheduleNativeNotifications();
    const before = toLocalDateString(new Date(mockPending.get(101).schedule.at));
    LocalStorage.saveCycleSettings({ ...LocalStorage.getCycleSettings(), menstrualLength: 7 });
    await scheduleNativeNotifications();
    const after = toLocalDateString(new Date(mockPending.get(101).schedule.at));
    expect(after).toBe(addDays(before, 2));
    expect(phaseOn(start, addDays(after, 1), 28, 7).phase).toBe('Follicular');
  });

  test('stale and legacy notifications are cancelled; disabled stays disabled', async () => {
    setup({ len: 28, settings: { phaseReminders: false, day1CheckIn: false } });
    [202, 203, 204, 205, 101].forEach(id => mockPending.set(id, { id, title: 'legacy' }));
    await scheduleNativeNotifications();
    expect(mockPending.size).toBe(0);
  });

  test('no partner data or mockPermission revoked clears the schedule', async () => {
    setup({ len: 28 });
    await scheduleNativeNotifications();
    expect(mockPending.size).toBeGreaterThan(0);
    localStorage.removeItem('cyclecoach_partner_profile_u-test');
    await scheduleNativeNotifications();
    expect(mockPending.size).toBe(0);
    setup({ len: 28 });
    await scheduleNativeNotifications();
    mockState.permission = 'denied';
    await scheduleNativeNotifications();
    expect(mockPending.size).toBe(0);
  });

  test('overlapping reschedules end with the latest data, no duplicates', async () => {
    setup({ len: 28, startDaysAgo: 20 });
    const p1 = scheduleNativeNotifications();
    const newStart = daysAgo(1);
    LocalStorage.addCycleEntry({ cycle_start_date: newStart, cycle_length: null, status: 'current' });
    const p2 = scheduleNativeNotifications();
    await Promise.all([p1, p2]);
    const ids = [...mockPending.keys()];
    expect(new Set(ids).size).toBe(ids.length);
    expect(phaseOn(newStart, addDays(toLocalDateString(new Date(mockPending.get(104).schedule.at)), 1), currentAvg(), 5).phase).toBe('Late Luteal/PMS');
  });

  test('logout cancel removes everything', async () => {
    setup({ len: 28 });
    await scheduleNativeNotifications();
    await cancelAllScheduled();
    expect(mockPending.size).toBe(0);
  });
});
