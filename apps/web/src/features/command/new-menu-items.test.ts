import { describe, expect, it } from 'vitest';
import { newMenuBlocks } from './new-menu-items';

describe('newMenuBlocks', () => {
  it('drops developer and design file types and keeps the rest in order', () => {
    const ids = [
      'New chat',
      'Document',
      'Deck',
      'Design',
      'Photoshop file',
      'Illustrator file',
      'Database',
      'Spreadsheet',
      'Skill',
      'Agent',
      'Code',
      'Folder',
    ];
    expect(newMenuBlocks(ids.map((id) => ({ id }))).map((b) => b.id)).toEqual([
      'New chat',
      'Document',
      'Spreadsheet',
      'Folder',
    ]);
  });
});
