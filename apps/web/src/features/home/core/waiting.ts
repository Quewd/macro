/**
 * How long an unread row has been waiting for the person, as a phone's
 * messages list shows it: when it started waiting, the compact count-up
 * beside its title, and where the little clock's hands point.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "<1m", "2m", "1h 5m", "3d": the count-up beside an unread title. */
export function formatWaiting(elapsedMs: number): string {
  const ms = Math.max(0, elapsedMs);
  if (ms < MINUTE) return '<1m';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  if (ms < DAY) {
    const hours = Math.floor(ms / HOUR);
    const minutes = Math.floor((ms % HOUR) / MINUTE);
    return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${Math.floor(ms / DAY)}d`;
}

/**
 * The clock's hands in degrees from 12 o'clock: the long hand sweeps once a
 * minute (so it visibly moves), the short hand once an hour.
 */
export function waitingClockHands(elapsedMs: number): {
  long: number;
  short: number;
} {
  const ms = Math.max(0, elapsedMs);
  return {
    long: ((ms % MINUTE) / MINUTE) * 360,
    short: ((ms % HOUR) / HOUR) * 360,
  };
}

/** A notification's fields this reads. */
type WaitingNotification = { created_at: string; state: string };

/**
 * When a row started waiting: its oldest unseen notification, else its last
 * activity (a session that needs an answer, an unread email).
 */
export function waitingSince(
  notifications: readonly WaitingNotification[] | undefined,
  lastActivity: number | undefined
): number | undefined {
  let oldest: number | undefined;
  for (const notification of notifications ?? []) {
    if (notification.state !== 'unseen') continue;
    const at = Date.parse(notification.created_at);
    if (Number.isFinite(at) && (oldest === undefined || at < oldest))
      oldest = at;
  }
  return oldest ?? lastActivity;
}

/**
 * Unread rows first, newest first, then the rest in their given order: as a
 * phone's messages list lifts a conversation the moment something arrives.
 */
export function unreadFirst<T>(
  items: readonly T[],
  isUnread: (item: T) => boolean,
  activity: (item: T) => number
): T[] {
  const unread = items.filter(isUnread);
  if (unread.length === 0) return [...items];
  unread.sort((a, b) => activity(b) - activity(a));
  return [...unread, ...items.filter((item) => !isUnread(item))];
}
