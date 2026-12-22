import { createRoot } from 'solid-js';
import { expect, it, vi } from 'vitest';
import { createTrashMenuRegistry } from './trash-menu';

it('the view menu has the Trash page action only while Trash is on screen', () => {
  createRoot((dispose) => {
    const registry = createTrashMenuRegistry();
    expect(registry.trashMenu()).toBeUndefined();
    const run = vi.fn();
    const action = {
      label: () => 'Empty Trash',
      enabled: () => true,
      run,
    };
    const release = registry.registerTrashMenu(action);
    expect(registry.trashMenu()).toBe(action);
    registry.trashMenu()?.run();
    expect(run).toHaveBeenCalledOnce();
    release();
    expect(registry.trashMenu()).toBeUndefined();
    dispose();
  });
});

it('an old Trash page leaving never takes away a newer one', () => {
  createRoot((dispose) => {
    const registry = createTrashMenuRegistry();
    const first = { label: () => 'a', enabled: () => true, run: () => {} };
    const second = { label: () => 'b', enabled: () => true, run: () => {} };
    const releaseFirst = registry.registerTrashMenu(first);
    registry.registerTrashMenu(second);
    releaseFirst();
    expect(registry.trashMenu()).toBe(second);
    dispose();
  });
});
