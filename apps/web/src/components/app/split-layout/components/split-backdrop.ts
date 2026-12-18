/**
 * Whether a split draws the cell field behind its page. No page does: every
 * top bar and page sits on the plain black surface (Eric 12-18: "should be
 * black background"). Kept as one function so the field can return per page.
 */
export function splitShowsBackdrop(
  _content: { type: string; id: string },
  _spotlight: boolean
): boolean {
  return false;
}
