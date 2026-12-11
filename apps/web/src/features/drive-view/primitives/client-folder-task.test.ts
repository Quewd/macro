import { SYSTEM_PROPERTY_IDS } from '@property/identifiers';
import type { PlacedFolder } from '@queries/storage/folder-placed';
import { describe, expect, it } from 'vitest';
import type { CategoryFolder } from '../core/asset-categories';
import { createClientFolderTaskRule } from './client-folder-task';

const ME = 'user-me';
const FOLDERS: CategoryFolder[] = [
  { id: 'clients', name: 'Clients', parentId: null, userId: ME },
  { id: 'acme', name: 'acme', parentId: 'clients', userId: ME },
  { id: 'promo', name: 'Promo', parentId: null, userId: ME },
  { id: 'theirs', name: 'Clients', parentId: null, userId: 'someone-else' },
];

const placed = (
  id: string,
  name: string,
  parentId: string | null,
  how: PlacedFolder['how'] = 'created'
): PlacedFolder => ({ id, name, parentId, how });

function setup(options?: {
  folders?: CategoryFolder[] | undefined;
  createSucceeds?: () => boolean;
  existing?: string[];
}) {
  let folders = options && 'folders' in options ? options.folders : FOLDERS;
  const tasks: Array<{ title: string; properties: unknown }> = [];
  const failed: string[] = [];
  const retries: Array<() => Promise<unknown>> = [];
  const memory = new Map<string, string>();
  const rule = createClientFolderTaskRule({
    loadFolders: async () => folders,
    userId: () => ME,
    hasTask: async (folderId) =>
      (options?.existing ?? []).includes(folderId) ||
      tasks.some((task) => JSON.stringify(task.properties).includes(folderId)),
    rememberedRoot: (userId) => memory.get(userId),
    rememberRoot: (userId, id) => memory.set(userId, id),
    createTask: async (title, properties) => {
      if (options?.createSucceeds && !options.createSucceeds()) return false;
      tasks.push({ title, properties });
      return true;
    },
    onFailed: (folder, retry) => {
      failed.push(folder.name);
      retries.push(retry);
    },
  });
  return {
    rule,
    tasks,
    failed,
    retries,
    memory,
    setFolders: (next: CategoryFolder[]) => {
      folders = next;
    },
  };
}

describe('client folder task rule', () => {
  it('gives a folder made in Clients one task whose Source is the folder', async () => {
    const { rule, tasks } = setup();
    expect(await rule(placed('new', 'bobsmith', 'clients'))).toBe('task');
    expect(tasks).toEqual([
      {
        title: 'bobsmith',
        properties: [
          [
            SYSTEM_PROPERTY_IDS.SOURCE,
            {
              valueType: 'ENTITY',
              refs: [{ entity_id: 'new', entity_type: 'PROJECT' }],
            },
          ],
        ],
      },
    ]);
  });

  it('gives Projects folders and folders deeper down no task', async () => {
    const { rule, tasks } = setup();
    expect(await rule(placed('p', 'launch', null))).toBe('none');
    expect(await rule(placed('s', 'cuts', 'promo'))).toBe('none');
    expect(await rule(placed('d', 'video', 'acme'))).toBe('none');
    expect(await rule(placed('t', 'x', 'theirs'))).toBe('none');
    expect(tasks).toHaveLength(0);
  });

  it('uploads and moves into Clients get a task too, once', async () => {
    const { rule, tasks } = setup();
    expect(await rule(placed('u', 'janedoe', 'clients', 'uploaded'))).toBe(
      'task'
    );
    expect(await rule(placed('m', 'promo', 'clients', 'moved'))).toBe('task');
    expect(await rule(placed('m', 'promo', 'clients', 'moved'))).toBe(
      'skipped'
    );
    expect(tasks.map((task) => task.title)).toEqual(['janedoe', 'promo']);
  });

  it('keeps Clients by its id after a rename', async () => {
    const { rule, tasks, setFolders } = setup();
    await rule(placed('a1', 'one', 'clients'));
    setFolders([
      { id: 'clients', name: 'Customers', parentId: null, userId: ME },
      { id: 'later', name: 'Clients', parentId: null, userId: ME },
    ]);
    expect(await rule(placed('a2', 'two', 'clients'))).toBe('task');
    expect(await rule(placed('a3', 'three', 'later'))).toBe('none');
    expect(tasks).toHaveLength(2);
  });

  it('a Clients folder made now counts for the next folder', async () => {
    const { rule, tasks, memory, setFolders } = setup({ folders: [] });
    setFolders([{ id: 'fresh', name: 'Clients', parentId: null, userId: ME }]);
    expect(await rule(placed('fresh', 'Clients', null))).toBe('none');
    expect(memory.get(ME)).toBe('fresh');
    expect(await rule(placed('c1', 'janedoe', 'fresh'))).toBe('task');
    expect(tasks).toHaveLength(1);
  });

  it('a folder is marked done only after its task exists, and Retry makes it', async () => {
    let succeed = false;
    const { rule, tasks, failed, retries } = setup({
      createSucceeds: () => succeed,
    });
    expect(await rule(placed('n', 'bobsmith', 'clients'))).toBe('failed');
    expect(failed).toEqual(['bobsmith']);
    succeed = true;
    expect(await retries[0]()).toBe('task');
    expect(tasks).toHaveLength(1);
  });

  it('a failed folder read offers Retry instead of skipping the folder', async () => {
    const { rule, failed, tasks } = setup({ folders: undefined });
    expect(await rule(placed('n', 'bobsmith', 'clients'))).toBe('failed');
    expect(failed).toEqual(['bobsmith']);
    expect(tasks).toHaveLength(0);
  });

  it('a Retry after the folder moved out of Clients makes no task', async () => {
    let succeed = false;
    const { rule, tasks, retries, setFolders } = setup({
      createSucceeds: () => succeed,
    });
    expect(await rule(placed('n', 'bobsmith', 'clients'))).toBe('failed');
    setFolders([
      ...FOLDERS,
      { id: 'n', name: 'bobsmith', parentId: 'promo', userId: ME },
    ]);
    succeed = true;
    expect(await retries[0]()).toBe('none');
    expect(tasks).toHaveLength(0);
  });

  it('a failed folder read stays quiet for folders known to be outside Clients', async () => {
    const { rule, failed, memory } = setup({ folders: undefined });
    memory.set(ME, 'clients');
    expect(await rule(placed('s', 'cuts', 'promo'))).toBe('none');
    expect(failed).toEqual([]);
  });

  it('a folder that already has its task gets no second one (after a reload)', async () => {
    const { rule, tasks } = setup({ existing: ['back'] });
    expect(await rule(placed('back', 'acme', 'clients', 'moved'))).toBe(
      'exists'
    );
    expect(tasks).toHaveLength(0);
  });
});
