/** When a conversation started, as its row names it. */
export type ConversationStart = {
  /** "12.12.26": month, day, year. */
  date: string;
  /** "1:00PM". */
  time: string;
};

/**
 * The start of a conversation in the person's time zone. The pattern is the
 * product's default name for a chat, not a locale's date format, so it reads
 * the same in every language. Undefined when the start is unknown.
 */
export function conversationStart(
  createdAt: string | number | Date | null | undefined,
  timeZone?: string
): ConversationStart | undefined {
  if (!createdAt) return undefined;
  const at = new Date(createdAt);
  if (Number.isNaN(at.getTime())) return undefined;
  const parts = new Intl.DateTimeFormat('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone,
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return {
    date: `${part('month')}.${part('day')}.${part('year')}`,
    time: `${part('hour')}:${part('minute')}${part('dayPeriod')}`,
  };
}
