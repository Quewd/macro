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
