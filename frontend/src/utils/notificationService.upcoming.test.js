/* Upcoming Reminders list + safeguards for the phase-notification fix. */
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } }));

const mockPending = new Map();
const mockState = { permission: 'granted', cancelCalls: 0 };
jest.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: mockState.permission }),
    getPending: async () => ({ notifications: [...mockPending.values()].map(n => ({ ...n, schedule: n.schedule && { at: new Date(n.schedule.at).toISOString() } })) }),
    cancel: async ({ notifications }) => { mockState.cancelCalls++; notifications.forEach(n => mockPending.delete(n.id)); },
    schedule: async ({ notifications }) => notifications.forEach(n => {
      if (mockPending.has(n.id)) throw new Error(`duplicate id ${n.id}`);
      mockPending.set(n.id, n);
    }),
    registerActionTypes: async () => {},
    addListener: async () => ({ remove: () => {} }),
  },
}));

const svc = require('./notificationService');
const { LocalStorage } = require('./localStorageManager');
const { getCycleInputs } = require('./cycleInputs');
const { predictPhaseForDate, parseDateLocal, toLocalDateString } = require('./cycleCalculations');

const daysAgo = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return toLocalDateString(d); };
const addDays = (s, n) => { const d = parseDateLocal(s); d.setDate(d.getDate() + n); return toLocalDateString(d); };

const setup = ({ len = 28, mLen = 5, startDaysAgo = 0, profileStart } = {}) => {
  localStorage.clear();
  localStorage.setItem('user', JSON.stringify({ id: 'u-test' }));
  LocalStorage.setUser('u-test');
  const current = daysAgo(startDaysAgo);
  const history = [1, 2, 3].reverse().map(i => ({ id: `c${i}`, cycle_start_date: addDays(current, -len * i), cycle_length: null }));
  history.push({ id: 'c0', cycle_start_date: current, cycle_length: null, status: 'current' });
  LocalStorage.saveCycleHistory(history);
  LocalStorage.savePartnerProfile({ partnerName: 'Sam', cycleStartDate: profileStart || current });
  LocalStorage.saveCycleSettings({ menstrualLength: mLen, lutealConstant: 14 });
  return current;
};

const snapshot = () => [...mockPending.values()].map(n => `${n.id}@${new Date(n.schedule.at).toISOString()}`).sort();

beforeEach(() => { mockPending.clear(); mockState.permission = 'granted'; mockState.cancelCalls = 0; });

describe(`Upcoming Reminders (TZ=${process.env.TZ})`, () => {
  test('lists only pending phase reminders from the device, sorted, with name/date/time/message', async () => {
    setup({ startDaysAgo: 0 });
    await svc.scheduleNativeNotifications();
    mockPending.set(999, { id: 999, title: 'Test notification', body: 'x', schedule: { at: new Date(Date.now() + 1000) } });
    const list = await svc.getUpcomingPhaseReminders();
    expect(list.map(r => r.id)).toEqual([101, 102, 103, 104, 105]); // no Day 1 (201), extension (301) or test (999)
    for (let i = 1; i < list.length; i++) expect(list[i].at >= list[i - 1].at).toBe(true);
    list.forEach(r => {
      expect(r.at.getHours()).toBe(9);
      expect(r.title).toBe(mockPending.get(r.id).title);
      expect(r.body).toBe(mockPending.get(r.id).body);
    });
  });

  test('each listed reminder names the predictor phase for the next local day', async () => {
    for (const [len, mLen, ago] of [[21, 3, 0], [28, 5, 3], [35, 7, 1], [45, 4, 0]]) {
      setup({ len, mLen, startDaysAgo: ago });
      mockPending.clear();
      await svc.scheduleNativeNotifications();
      const inputs = getCycleInputs();
      const list = await svc.getUpcomingPhaseReminders();
      expect(list.length).toBeGreaterThan(0);
      list.forEach(r => {
        const tomorrow = addDays(toLocalDateString(r.at), 1);
        expect(predictPhaseForDate(inputs.cycleStartDate, tomorrow, inputs.avgLen, inputs.mLen).phaseName).toBe(r.phaseKey);
        expect(predictPhaseForDate(inputs.cycleStartDate, toLocalDateString(r.at), inputs.avgLen, inputs.mLen).phaseName).not.toBe(r.phaseKey);
      });
    }
  });

  test('predictor and scheduler use the same inputs even when the profile date lags history', async () => {
    const current = setup({ startDaysAgo: 2, profileStart: daysAgo(30) });
    expect(getCycleInputs().cycleStartDate).toBe(current);
    await svc.scheduleNativeNotifications();
    const list = await svc.getUpcomingPhaseReminders();
    const inputs = getCycleInputs();
    list.forEach(r => expect(predictPhaseForDate(inputs.cycleStartDate, addDays(toLocalDateString(r.at), 1), inputs.avgLen, inputs.mLen).phaseName).toBe(r.phaseKey));
  });

  test('legacy pending reminders without metadata still map by id; past ones are hidden', async () => {
    mockPending.set(104, { id: 104, title: 'PMS phase tomorrow', body: 'b', schedule: { at: new Date(Date.now() + 86400000) } });
    mockPending.set(101, { id: 101, title: 'old', body: 'b', schedule: { at: new Date(Date.now() - 86400000) } });
    const list = await svc.getUpcomingPhaseReminders();
    expect(list).toHaveLength(1);
    expect(list[0].phaseKey).toBe('Late Luteal/PMS');
  });

  test('phase reminders off: list is empty but Day 1 check-in stays scheduled', async () => {
    setup();
    LocalStorage.saveNotificationSettings({ phaseReminders: false, day1CheckIn: true });
    await svc.scheduleNativeNotifications();
    expect(await svc.getUpcomingPhaseReminders()).toEqual([]);
    expect(mockPending.has(201)).toBe(true);
  });

  test('permission revoked: rescheduling leaves nothing listed', async () => {
    setup();
    await svc.scheduleNativeNotifications();
    mockState.permission = 'denied';
    await svc.scheduleNativeNotifications();
    expect(await svc.getUpcomingPhaseReminders()).toEqual([]);
  });

  test('a change event fires after every reschedule and after logout cleanup', async () => {
    setup();
    const handler = jest.fn();
    window.addEventListener(svc.NOTIFICATIONS_CHANGED_EVENT, handler);
    await svc.scheduleNativeNotifications();
    const afterSchedule = handler.mock.calls.length;
    expect(afterSchedule).toBeGreaterThan(0);
    await svc.cancelAllScheduled();
    expect(handler.mock.calls.length).toBeGreaterThan(afterSchedule);
    window.removeEventListener(svc.NOTIFICATIONS_CHANGED_EVENT, handler);
  });
});

describe(`Safeguards (TZ=${process.env.TZ})`, () => {
  test('repeated foregrounding (many overlapping reschedules) gives the identical schedule, no duplicates or gaps', async () => {
    setup({ startDaysAgo: 4 });
    await svc.scheduleNativeNotifications();
    const once = snapshot();
    await Promise.all(Array.from({ length: 12 }, () => svc.rescheduleNotifications()));
    expect(snapshot()).toEqual(once);
    for (let i = 0; i < 5; i++) await svc.rescheduleNotifications();
    expect(snapshot()).toEqual(once);
    expect([...mockPending.keys()].sort()).toEqual([101, 102, 103, 104, 105, 201, 301].filter(id => mockPending.has(id)).sort());
  });

  test('rescheduling keeps a just-sent test notification; only Cycle Coach reminders are rebuilt', async () => {
    setup();
    await svc.sendTestNotification();
    await svc.scheduleNativeNotifications();
    expect(mockPending.has(999)).toBe(true);
    expect(mockPending.has(201)).toBe(true); // Day 1 check-in rebuilt, not lost
    expect(mockPending.has(301)).toBe(true); // extension alert rebuilt, not lost
  });

  test('logout clears scheduled notifications but keeps history, partner, consent and preferences', async () => {
    setup();
    LocalStorage.saveConsent(true);
    LocalStorage.saveNotificationSettings({ phaseReminders: true, day1CheckIn: false });
    LocalStorage.saveCycleSettings({ menstrualLength: 6, lutealConstant: 14 });
    LocalStorage.savePreferences?.({ theme: 'x' });
    await svc.scheduleNativeNotifications();
    const before = {
      history: LocalStorage.getCycleHistory(), profile: LocalStorage.getPartnerProfile(), consent: LocalStorage.getConsent(),
      notif: LocalStorage.getNotificationSettings(), cycle: LocalStorage.getCycleSettings(), prefs: LocalStorage.getPreferences(),
      gate: localStorage.getItem('cyclecoach_consent_granted_u-test'),
    };

    await svc.cancelAllScheduled();
    LocalStorage.clearOnLogout();
    expect(mockPending.size).toBe(0);
    expect(localStorage.getItem('user')).toBeNull();

    LocalStorage.setUser('u-test'); // same user signs back in
    expect(LocalStorage.getCycleHistory()).toEqual(before.history);
    expect(LocalStorage.getPartnerProfile()).toEqual(before.profile);
    expect(LocalStorage.getConsent()).toEqual(before.consent);
    expect(LocalStorage.getConsent().granted).toBe(true);
    expect(LocalStorage.getNotificationSettings()).toEqual(before.notif);
    expect(LocalStorage.getCycleSettings()).toEqual(before.cycle);
    expect(LocalStorage.getPreferences()).toEqual(before.prefs);
    expect(localStorage.getItem('cyclecoach_consent_granted_u-test')).toBe(before.gate);
  });
});

test('predictPhaseForDate agrees with the Dashboard getPhaseInfo for every day of 21–45 day cycles', () => {
  const { getPhaseInfo } = require('./cycleCalculations');
  for (const len of [21, 24, 28, 32, 35, 45]) for (const mLen of [3, 5, 7]) {
    const start = '2026-03-01';
    for (let day = 1; day <= len; day++) {
      expect(predictPhaseForDate(start, addDays(start, day - 1), len, mLen).phaseName).toBe(getPhaseInfo(day, len, mLen, 14).phase);
    }
  }
});
