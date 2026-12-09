/** The launcher's "Open" row lists these creatables first, in this order. */
const LEADING: readonly string[] = [
  'agent',
  'md',
  'spreadsheet',
  'canvas',
  'slides',
  'database',
];

/**
 * The create menu's entries in the launcher's order: chat, document, sheet,
 * canvas (whiteboard), deck and database first, then every other creatable in
 * the create menu's own order. Nothing is dropped and nothing is invented.
 */
export function launcherTiles<T extends { blockName: string }>(
  blocks: readonly T[]
): T[] {
  const rank = (block: T) => {
    const index = LEADING.indexOf(block.blockName);
    return index === -1 ? LEADING.length : index;
  };
  return blocks
    .map((block, order) => ({ block, order }))
    .sort((a, b) => rank(a.block) - rank(b.block) || a.order - b.order)
    .map(({ block }) => block);
}
