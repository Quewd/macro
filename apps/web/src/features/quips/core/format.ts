/** How long ago a quip was posted: "now", "5m", "3h", then the date. */
export function quipAge(
  createdAt: string,
  now: number,
  locale: string
): string {
  const then = new Date(createdAt);
  const minutes = Math.floor((now - then.getTime()) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    ...(then.getFullYear() === new Date(now).getFullYear()
      ? {}
      : { year: 'numeric' }),
  }).format(then);
}

/** Characters as the server counts them: an emoji is one. */
export const quipLength = (text: string): number => [...text.trim()].length;

export const MAX_QUIP = 280;

export function initials(name: string): string {
  return name
    .split(/[\s_]+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
}
