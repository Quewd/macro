import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Place = 'all' | 'loose' | { folderId: string } | undefined;

const FOLDERS = [
  { quewdId: 'q-work', kind: 'folder', metadata: { name: 'Work' } },
  {
    quewdId: 'q-edits',
    kind: 'folder',
    metadata: { name: 'Edits', parentId: 'q-work' },
  },
];
const file = (quewdId: string, folderId?: string) => ({
  quewdId,
  kind: 'file',
  metadata: { name: `${quewdId}.mp4`, ...(folderId ? { folderId } : {}) },
});
const FILES = [
  file('in-work', 'q-work'),
  file('in-edits', 'q-edits'),
  file('in-none'),
  file('in-unlisted', 'q-gone'),
];

const [search, setSearch] = createSignal('');
const [projectId, setProjectId] = createSignal<string | undefined>();
const asked = vi.hoisted(() => ({ place: (): unknown => undefined }));

vi.mock('../../context/drive-context', () => ({
  useDriveView: () => ({
    state: {
      value: () => ({
        search: search(),
        location: { kind: 'folder', id: projectId() ?? null },
      }),
      projectId,
      setSearch,
      selectFolder: () => undefined,
    },
    sidebar: {
      folders: () => [{ id: 'v2-work', name: 'Work', userId: 'me' }],
    },
    actions: { userId: () => 'me' },
  }),
}));
vi.mock('../../primitives/client-folder-tasks-app', () => ({
  rememberedClientsRoot: () => undefined,
}));
// Answers like the server: only the files of the place asked for.
vi.mock('@app/features/quewd-data/queries', () => ({
  useQuewdItems: () => ({
    items: () => FOLDERS,
    ready: () => true,
    error: () => false,
    retry: () => undefined,
  }),
  useQuewdFiles: (place: () => Place) => {
    asked.place = place;
    const listed = new Set(FOLDERS.map((folder) => folder.quewdId));
    return {
      items: () => {
        const at = place();
        if (!at) return [];
        if (at === 'all') return FILES;
        return FILES.filter(({ metadata }) => {
          const folderId = (metadata as { folderId?: string }).folderId;
          return at === 'loose'
            ? !folderId || !listed.has(folderId)
            : folderId === at.folderId;
        });
      },
      ready: () => place() !== undefined,
      error: () => false,
      retry: () => undefined,
    };
  },
}));

import { useImportedContents } from './use-imported-folders';

const shown = (hasFilters = false) =>
  createRoot((dispose) => {
    const { contents } = useImportedContents({ hasFilters: () => hasFilters });
    const files = contents()?.files.map((entry) => entry.id);
    const place = asked.place();
    dispose();
    return { files, place };
  });

beforeEach(() => {
  setSearch('');
  setProjectId(undefined);
});
afterEach(() => vi.clearAllMocks());

it('a V2 folder shows every file of its imported twin, asking for that folder only', () => {
  setProjectId('v2-work');
  expect(shown()).toEqual({
    files: ['in-work'],
    place: { folderId: 'q-work' },
  });
});

it('the Assets root shows the files in no folder and in one that is not listed', () => {
  expect(shown()).toEqual({
    files: ['in-none', 'in-unlisted'],
    place: 'loose',
  });
});

it('a search reads every name, and inside a folder keeps to what is under it', () => {
  setSearch('in-');
  expect(shown().files).toHaveLength(FILES.length);
  setProjectId('v2-work');
  expect(shown()).toEqual({ files: ['in-edits', 'in-work'], place: 'all' });
});

it('a filtered list asks for no imported files', () => {
  expect(shown(true)).toEqual({ files: undefined, place: undefined });
});
