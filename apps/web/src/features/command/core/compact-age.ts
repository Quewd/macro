import type { DateValue } from '@core/util/date';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

/**
 * How long ago, in the fewest characters (ChatGPT's search palette): "now",
 * "5m", "17h", "3d", "2w", then the date ("Mar 5"; "Mar 5, 2025" in another
 * year). Undefined for a missing or unreadable date.
 */
export function formatCompactAge(
  value: DateValue | null | undefined,
  now: Date = new Date()
): string | undefined {
  if (value === null || value === undefined) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  if (Number.isNaN(time)) return undefined;
  const elapsed = Math.max(0, now.getTime() - time);
  if (elapsed < MINUTE) return 'now';
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`;
  if (elapsed < WEEK) return `${Math.floor(elapsed / DAY)}d`;
  if (elapsed < 5 * WEEK) return `${Math.floor(elapsed / WEEK)}w`;
  const month = date.toLocaleDateString('en-US', { month: 'short' });
  return date.getFullYear() === now.getFullYear()
    ? `${month} ${date.getDate()}`
    : `${month} ${date.getDate()}, ${date.getFullYear()}`;
}
