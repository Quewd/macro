import { createRoot, createSignal } from 'solid-js';
import { beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

async function setup(initial: string[] = []) {
  const { createOpenFolders } = await import('./open-folders');
  const [path, setPath] = createSignal<readonly string[]>(initial);
  const [folders, dispose] = createRoot((dispose) => [
    createOpenFolders(path),
    dispose,
  ]);
  return { folders, setPath, dispose };
}

it('starts with everything closed', async () => {
  const { folders } = await setup();
  expect(folders.ids()).toEqual([]);
  expect(folders.isOpen('a')).toBe(false);
});

it('remembers what was opened and closed by hand', async () => {
  const first = await setup();
  first.folders.toggle('a');
  first.folders.toggle('b');
  first.folders.toggle('a');
  vi.resetModules();
  const second = await setup();
  expect(second.folders.ids()).toEqual(['b']);
});

it('opens the path to the current folder, and closes it on leaving', async () => {
  const { folders, setPath } = await setup(['a', 'b']);
  expect(folders.ids()).toEqual(['a', 'b']);
  setPath([]);
  expect(folders.ids()).toEqual([]);
});

it('never saves the path', async () => {
  await setup(['a']);
  vi.resetModules();
  expect((await setup()).folders.ids()).toEqual([]);
});

it('lets a folder on the path be closed until the place changes', async () => {
  const { folders, setPath } = await setup(['a']);
  folders.toggle('a');
  expect(folders.isOpen('a')).toBe(false);
  setPath(['a']);
  expect(folders.isOpen('a')).toBe(false);
  setPath(['a', 'b']);
  expect(folders.isOpen('a')).toBe(true);
});

it('ignores saved state it cannot read', async () => {
  localStorage.setItem('quewd:assets-folders:open-ids', '{broken');
  expect((await setup()).folders.ids()).toEqual([]);
});
