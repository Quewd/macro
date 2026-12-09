import { describe, expect, it } from 'vitest';
import { launcherTiles } from './launcher';

describe('launcherTiles', () => {
  it('leads with chat, document, sheet and canvas, then keeps every other creatable in order', () => {
    const menu = [
      'email',
      'routine',
      'agent',
      'database',
      'form',
      'md',
      'task',
      'canvas',
      'spreadsheet',
      'code',
    ].map((blockName) => ({ blockName }));

    expect(launcherTiles(menu).map((tile) => tile.blockName)).toEqual([
      'agent',
      'md',
      'spreadsheet',
      'canvas',
      'database',
      'email',
      'routine',
      'form',
      'task',
      'code',
    ]);
  });

  it('shows only what the create menu offers', () => {
    expect(launcherTiles([{ blockName: 'task' }])).toEqual([
      { blockName: 'task' },
    ]);
  });
});
