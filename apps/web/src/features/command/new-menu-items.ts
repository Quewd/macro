import type { CreatableBlock } from './types';

/**
 * Developer and design file types the New menus leave out (Eric, 2026-12-21):
 * they still open from their own pages (an Agents list's +, Assets), but the
 * everyday New menu lists what people make in Quewd.
 */
export const NEW_MENU_HIDDEN_IDS: ReadonlySet<string> = new Set([
  'Photoshop file',
  'Illustrator file',
  'Deck',
  'Design',
  'Design with AI',
  'Skill',
  'Agent',
  'Code',
  'Database',
]);

/** The entries a New menu shows. */
export function newMenuBlocks<T extends Pick<CreatableBlock, 'id'>>(
  blocks: readonly T[]
): T[] {
  return blocks.filter((block) => !NEW_MENU_HIDDEN_IDS.has(block.id ?? ''));
}
