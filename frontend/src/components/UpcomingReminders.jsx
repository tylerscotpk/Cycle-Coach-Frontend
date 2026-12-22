import { useCallback, useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { PHASE_CONTENT } from '../utils/phaseContent';
import { getUpcomingPhaseReminders, isNativePlatform, rescheduleNotifications, NOTIFICATIONS_CHANGED_EVENT } from '../utils/notificationService';

const PHASE_COLORS = {
  'Menstrual': 'from-red-500/20 to-red-600/10 border-red-500/30',
  'Follicular': 'from-green-500/20 to-green-600/10 border-green-500/30',
  'Ovulation': 'from-pink-500/20 to-pink-600/10 border-pink-500/30',
  'Early Luteal': 'from-blue-500/20 to-blue-600/10 border-blue-500/30',
  'Late Luteal/PMS': 'from-orange-500/20 to-orange-600/10 border-orange-500/30',
};

const Notice = ({ testId, children }) => (
  <p className="text-slate-400 text-sm bg-slate-700/30 rounded-lg p-3" data-testid={testId}>{children}</p>
);

const ReminderRow = ({ r }) => {
  const name = PHASE_CONTENT[r.phaseKey]?.name || r.phaseKey;
  const date = r.at.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const time = r.at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <li className={`bg-gradient-to-br border rounded-lg p-3 ${PHASE_COLORS[r.phaseKey] || 'border-slate-600'}`} data-testid={`upcoming-reminder-${r.id}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-white font-medium text-sm" data-testid={`upcoming-reminder-phase-${r.id}`}>{name}</span>
        <span className="text-slate-300 text-xs" data-testid={`upcoming-reminder-when-${r.id}`}>{date} &middot; {time}</span>
      </div>
      <p className="text-slate-200 text-xs mt-1 font-medium">{r.title}</p>
      <p className="text-slate-400 text-xs mt-0.5">{r.body}</p>
    </li>
  );
};

export const UpcomingReminders = ({ permissionStatus, phaseRemindersOn }) => {
  const native = isNativePlatform();
  const [reminders, setReminders] = useState(null);

  const load = useCallback(async () => {
    try { setReminders(await getUpcomingPhaseReminders()); } catch { setReminders([]); }
  }, []);

  useEffect(() => {
    if (!native) return undefined;
    load();
    // Foreground: rebuild from current data; the change event then reloads the list
    const onVisible = () => { if (!document.hidden) rescheduleNotifications(); };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, load);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [native, load, permissionStatus, phaseRemindersOn]);

  let content;
  if (!native) content = <Notice testId="upcoming-reminders-web">Scheduled reminders are listed in the iPhone and Android app. In the browser, reminders appear while Cycle Coach is open.</Notice>;
  else if (permissionStatus === 'unsupported') content = <Notice testId="upcoming-reminders-unavailable">Notifications are not available on this device.</Notice>;
  else if (permissionStatus !== 'granted') content = <Notice testId="upcoming-reminders-disabled">Notifications are turned off, so no reminders are scheduled.</Notice>;
  else if (!phaseRemindersOn) content = <Notice testId="upcoming-reminders-off">Phase Reminders are off. Turn them on above to schedule reminders.</Notice>;
  else if (reminders === null) content = <Notice testId="upcoming-reminders-loading">Checking scheduled reminders...</Notice>;
  else if (!reminders.length) content = <Notice testId="upcoming-reminders-empty">No phase reminders are scheduled right now. Log her latest period to schedule the next ones.</Notice>;
  else content = <ul className="space-y-2" data-testid="upcoming-reminders-list">{reminders.map(r => <ReminderRow key={r.id} r={r} />)}</ul>;

  return (
    <div className="space-y-2" data-testid="upcoming-reminders-section">
      <div className="flex items-center gap-2">
        <Bell className="w-4 h-4 text-cyan-400" />
        <h3 className="text-white font-medium text-sm">Upcoming Reminders</h3>
      </div>
      {content}
    </div>
  );
};
