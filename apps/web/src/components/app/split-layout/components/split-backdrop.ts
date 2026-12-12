/**
 * Whether a split draws Eric's cell field behind its page: every page,
 * Explore included (his Explore design sits on the field), but not a
 * spotlight, which floats over another page.
 */
export function splitShowsBackdrop(
  _content: { type: string; id: string },
  spotlight: boolean
): boolean {
  return !spotlight;
}
