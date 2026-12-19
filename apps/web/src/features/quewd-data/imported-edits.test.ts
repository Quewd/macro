import { QueryClient } from '@tanstack/solid-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { replaceQuewdDrive } from './drive-api';
import {
  applyChanges,
  type EditTarget,
  makeFolder,
  movePlan,
  renamePlan,
} from './imported-edits';
import type { QuewdItem } from './model';

const file = (
  quewdId: string,
  name: string,
  folderId?: string
): EditTarget => ({
  quewdId,
  kind: 'file',
  name,
  folderId,
});
const folder = (quewdId: string, path: string): EditTarget => ({
  quewdId,
  kind: 'folder',
  name: path.split('/').at(-1)!,
  path,
});

it('a rename changes only the name, and undo puts the old one back', () => {
  expect(renamePlan(file('a', 'cut.mp4', 'f1'), ' final cut.mp4 ')).toEqual({
    forward: [{ quewdId: 'a', name: 'final cut.mp4' }],
    back: [{ quewdId: 'a', name: 'cut.mp4' }],
  });
  // No change, an empty name: nothing to send.
  expect(renamePlan(file('a', 'cut.mp4'), 'cut.mp4')).toBeNull();
  expect(renamePlan(file('a', 'cut.mp4'), '   ')).toBeNull();
  // A slash would make a new folder level: it becomes a dash.
  expect(renamePlan(folder('d', 'Clients/acme'), 'acme/2026')?.forward).toEqual(
    [{ quewdId: 'd', name: 'acme-2026' }]
  );
});

it('files move by folder, folders by path, and undo restores both', () => {
  const plan = movePlan(
    [file('a', 'cut.mp4', 'f1'), folder('d', 'Clients/acme')],
    { id: 'f9', path: 'Archive' }
  );
  expect(plan).toEqual({
    forward: [
      { quewdId: 'a', folderId: 'f9' },
      { quewdId: 'd', path: 'Archive/acme' },
    ],
    back: [
      { quewdId: 'a', folderId: 'f1' },
      { quewdId: 'd', path: 'Clients/acme' },
    ],
  });
});

it('nothing moves into itself, below itself, or where it already is', () => {
  const acme = folder('d', 'Clients/acme');
  expect(movePlan([acme], { id: 'd', path: 'Clients/acme' })).toBeNull();
  expect(movePlan([acme], { id: 'e', path: 'Clients/acme/2026' })).toBeNull();
  expect(movePlan([acme], { id: 'c', path: 'Clients' })).toBeNull();
  expect(movePlan([file('a', 'x', 'f1')], { id: 'f1', path: 'F' })).toBeNull();
  // A folder whose name only starts the same is not below it.
  expect(movePlan([acme], { id: 'e', path: 'Clients/acme2' })?.forward).toEqual(
    [{ quewdId: 'd', path: 'Clients/acme2/acme' }]
  );
  // To the top of the library.
  expect(movePlan([acme], null)?.forward).toEqual([
    { quewdId: 'd', path: 'acme' },
  ]);
  // A file in no folder has nowhere to go back to.
  expect(movePlan([file('a', 'x')], { id: 'f1', path: 'F' })).toBeNull();
});

const row = (quewdId: string, folderId: string): QuewdItem => ({
  quewdId,
  kind: 'file',
  metadata: { name: quewdId, folderId },
});

let client: QueryClient;
const edit = vi.fn();
const createFolder = vi.fn();
beforeEach(() => {
  client = new QueryClient();
  edit.mockReset();
  createFolder.mockReset();
  replaceQuewdDrive({
    search: vi.fn(),
    edit,
    createFolder,
    starred: vi.fn(),
    trash: vi.fn(),
  });
});

it('an answer updates every loaded list and reads the changed ones again', async () => {
  client.setQueryData(
    ['quewd', 'items', 'file'],
    [row('a', 'f1'), row('b', 'f1')]
  );
  client.setQueryData(['quewd', 'items', 'file', 'f1'], [row('a', 'f1')]);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  edit.mockResolvedValue({ items: [row('a', 'f9')], descendants: 0 });

  await applyChanges(client, [{ quewdId: 'a', folderId: 'f9' }]);

  expect(edit).toHaveBeenCalledWith([{ quewdId: 'a', folderId: 'f9' }]);
  expect(client.getQueryData(['quewd', 'items', 'file'])).toEqual([
    row('a', 'f9'),
    row('b', 'f1'),
  ]);
  expect(client.getQueryData(['quewd', 'items', 'file', 'f1'])).toEqual([
    row('a', 'f9'),
  ]);
  // The folder list is not read again for a file move.
  expect(
    invalidate.mock.calls.some(
      ([filters]) => filters?.queryKey?.join() === 'quewd,items,folder'
    )
  ).toBe(false);
});

it('a refused edit changes nothing on screen', async () => {
  client.setQueryData(['quewd', 'items', 'file'], [row('a', 'f1')]);
  edit.mockRejectedValue(new Error('404'));
  await expect(
    applyChanges(client, [{ quewdId: 'a', folderId: 'f9' }])
  ).rejects.toThrow();
  expect(client.getQueryData(['quewd', 'items', 'file'])).toEqual([
    row('a', 'f1'),
  ]);
});

it('a new folder is listed at once', async () => {
  const made: QuewdItem = {
    quewdId: 'app-1',
    kind: 'folder',
    metadata: { name: 'Raw', path: 'Clients/acme/Raw', parentId: 'd' },
  };
  client.setQueryData(['quewd', 'items', 'folder'], []);
  createFolder.mockResolvedValue(made);
  expect(await makeFolder(client, ' Raw ', 'd')).toEqual(made);
  expect(createFolder).toHaveBeenCalledWith('Raw', 'd');
  expect(client.getQueryData(['quewd', 'items', 'folder'])).toEqual([made]);
  expect(await makeFolder(client, '  ')).toBeNull();
});

it('moving to Trash takes the row off every list and reads Starred and Trash again', async () => {
  client.setQueryData(
    ['quewd', 'items', 'file'],
    [row('a', 'f1'), row('b', 'f1')]
  );
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  edit.mockResolvedValue({
    items: [{ ...row('a', 'f1'), metadata: { hidden: true, trashed: true } }],
    descendants: 0,
  });

  await applyChanges(client, [{ quewdId: 'a', trashed: true }]);

  expect(client.getQueryData(['quewd', 'items', 'file'])).toEqual([
    row('b', 'f1'),
  ]);
  const keys = invalidate.mock.calls.map(([f]) => f?.queryKey?.join());
  expect(keys).toContain('quewd,starred');
  expect(keys).toContain('quewd,trash');
});

it('restoring reads every list again, since the row is not in any of them', async () => {
  client.setQueryData(['quewd', 'items', 'file'], [row('b', 'f1')]);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  edit.mockResolvedValue({ items: [row('a', 'f1')], descendants: 0 });

  await applyChanges(client, [{ quewdId: 'a', trashed: false }]);

  expect(
    invalidate.mock.calls.some(
      ([filters]) => filters?.queryKey?.join() === 'quewd,items'
    )
  ).toBe(true);
});

it('an edited row keeps its date: the answer has none', async () => {
  const dated: QuewdItem = {
    quewdId: 'a',
    kind: 'file',
    metadata: { name: 'cut.mp4', importedAt: '2026-10-05T12:00:00Z' },
  };
  client.setQueryData(['quewd', 'items', 'file'], [dated]);
  edit.mockResolvedValue({
    items: [
      { quewdId: 'a', kind: 'file', metadata: { name: 'final.mp4' } },
    ],
    descendants: 0,
  });

  await applyChanges(client, [{ quewdId: 'a', name: 'final.mp4' }]);

  expect(client.getQueryData(['quewd', 'items', 'file'])).toEqual([
    {
      quewdId: 'a',
      kind: 'file',
      metadata: { name: 'final.mp4', importedAt: '2026-10-05T12:00:00Z' },
    },
  ]);
});
