/**
 * Whether a Reminder really notifies its maker when its time comes. V2 has no
 * task-time notification yet (crates/reminders snoozes mail threads only), so
 * the Reminder entry stays out of "+ New" until the server's notifier ships:
 * a reminder that never goes off is worse than none. Turn this on with that
 * server release.
 */
export const TASK_REMINDERS_NOTIFY = false;
