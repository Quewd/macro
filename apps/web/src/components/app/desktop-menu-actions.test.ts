import { describe, expect, it, vi } from 'vitest';
import { type MenuActionHandlers, runMenuAction } from './desktop-menu-actions';

function handlers(): MenuActionHandlers {
  return {
    'new-chat': vi.fn(),
    search: vi.fn(),
    settings: vi.fn(),
    'toggle-sidebar': vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    'keyboard-shortcuts': vi.fn(),
  };
}

describe('runMenuAction', () => {
  it.each([
    'new-chat',
    'search',
    'settings',
    'toggle-sidebar',
    'back',
    'forward',
    'keyboard-shortcuts',
  ] as const)('runs only the %s handler', (action) => {
    const all = handlers();
    expect(runMenuAction(action, all)).toBe(true);
    for (const [name, handler] of Object.entries(all)) {
      expect(handler).toHaveBeenCalledTimes(name === action ? 1 : 0);
    }
  });

  it('ignores an action this build does not know', () => {
    const all = handlers();
    expect(runMenuAction('print', all)).toBe(false);
    expect(runMenuAction(undefined, all)).toBe(false);
    for (const handler of Object.values(all))
      expect(handler).not.toHaveBeenCalled();
  });
});
