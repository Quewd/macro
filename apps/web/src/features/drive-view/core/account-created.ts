/** The oldest valid date of the list, as the original ISO string. */
export function oldestDate(
  dates: readonly (string | number | Date | null | undefined)[]
): string | undefined {
  let best: { at: number; iso: string } | undefined;
  for (const raw of dates) {
    if (raw === null || raw === undefined || raw === '') continue;
    const at = new Date(raw).getTime();
    if (Number.isNaN(at)) continue;
    if (!best || at < best.at) best = { at, iso: new Date(at).toISOString() };
  }
  return best?.iso;
}

/**
 * The date shown for Assets system folders (Clients, Media, Recent, ...),
 * which have no created_at of their own: the oldest app folder, else the
 * oldest item the account owns, else the account's own creation date.
 */
export function systemFolderCreated(input: {
  folders: readonly (string | undefined)[];
  items: readonly (string | number | undefined)[];
  account: string | undefined;
}): string | undefined {
  return (
    oldestDate(input.folders) ??
    oldestDate(input.items) ??
    oldestDate([input.account])
  );
}
