/**
 * Whether a split draws Eric's cell field behind its page: every page but
 * Explore (which draws its own feed edge to edge), and not in a spotlight,
 * which floats over another page.
 */
export function splitShowsBackdrop(
  content: { type: string; id: string },
  spotlight: boolean
): boolean {
  if (spotlight) return false;
  return !(content.type === 'component' && content.id === 'explore');
}
