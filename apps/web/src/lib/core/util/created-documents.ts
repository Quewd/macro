/**
 * Documents this tab created a moment ago.
 *
 * A new document has no cached snapshot on the server until it has been
 * saved and compacted, so the first open must not ask for one: the answer
 * is always 404. Its content comes from the create and the sync service.
 */
const GRACE_MS = 60_000;
const created = new Map<string, number>();

export function rememberCreatedDocument(id: string): void {
  const now = Date.now();
  for (const [key, at] of created) if (now - at >= GRACE_MS) created.delete(key);
  created.set(id, now);
}

/** Whether this tab created `id` within the last minute. */
export function createdInThisTab(id: string): boolean {
  const at = created.get(id);
  if (at === undefined) return false;
  if (Date.now() - at < GRACE_MS) return true;
  created.delete(id);
  return false;
}
