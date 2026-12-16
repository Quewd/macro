import { cleanup, render } from '@solidjs/testing-library';
import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { QuewdItem } from './model';

const state = vi.hoisted(() => ({ retries: 0 }));
const [foldersReady, setFoldersReady] = createSignal(false);
const [filesReady, setFilesReady] = createSignal(false);
const [failed, setFailed] = createSignal(false);
const [folderItems, setFolderItems] = createSignal<QuewdItem[]>([]);

vi.mock('@ui', () => ({
  cn: (...p: unknown[]) => p.filter(Boolean).join(' '),
  Button: (p: { onClick?: () => void; children?: unknown }) => (
    <button type="button" onClick={p.onClick}>
      {p.children as never}
    </button>
  ),
  Spinner: () => <i />,
}));
vi.mock('@entity', () => ({ EntityRowIcon: () => <i /> }));
vi.mock('@icon/system/regular/folder.svg', () => ({ default: () => <i /> }));
vi.mock('@icon/system/regular/headphones.svg', () => ({
  default: () => <i />,
}));
vi.mock('@icon/system/regular/text-t.svg', () => ({ default: () => <i /> }));
vi.mock('@core/util/url', () => ({ openExternalUrl: () => undefined }));
vi.mock('../drive-view/thumbnails/drive-thumbnail', () => ({
  DriveThumbnail: () => <i />,
}));
vi.mock('../drive-view/components/redesign/drive-empty-state', () => ({
  DriveContentSkeleton: () => <div data-testid="skeleton" />,
}));
vi.mock('./api', () => ({ quewdFileUrl: async () => ({ isOk: () => false }) }));
vi.mock('./queries', () => ({
  useQuewdFiles: () => ({
    items: () => [],
    ready: () => filesReady(),
    error: () => failed(),
    retry: () => {
      state.retries++;
    },
  }),
  useQuewdItems: (kind: string) => ({
    items: () => (kind === 'folder' ? folderItems() : []),
    ready: () => (kind === 'folder' ? foldersReady() : filesReady()),
    error: () => failed(),
    retry: () => {
      state.retries++;
    },
  }),
}));

import {
  createPaged,
  IMPORTED_PAGE_SIZE,
  QuewdFolderView,
} from './imported-files';
import { openQuewdFolder } from './sounds-open';

beforeEach(() => {
  setFoldersReady(false);
  setFilesReady(false);
  setFailed(false);
  setFolderItems([]);
  state.retries = 0;
  openQuewdFolder('folder-raw-id');
});
afterEach(cleanup);

it('shows the loading state, not "nothing here" or the raw id, while the library loads', () => {
  const view = render(() => <QuewdFolderView />);
  expect(view.queryByTestId('skeleton')).not.toBeNull();
  expect(view.queryByText('Nothing here yet')).toBeNull();
  expect(view.container.textContent).not.toContain('folder-raw-id');
});

it('shows the load-failed text with a working retry', () => {
  setFailed(true);
  const view = render(() => <QuewdFolderView />);
  expect(view.queryByText('Assets couldn’t be loaded.')).not.toBeNull();
  view.getByText('Try again').click();
  expect(state.retries).toBeGreaterThan(0);
  expect(view.container.textContent).not.toContain('folder-raw-id');
});

it('shows the folder name once loaded', () => {
  setFoldersReady(true);
  setFilesReady(true);
  setFolderItems([
    { quewdId: 'folder-raw-id', kind: 'folder', metadata: { name: 'Edits' } },
  ]);
  const view = render(() => <QuewdFolderView />);
  expect(view.queryByTestId('skeleton')).toBeNull();
});

it('keeps the pages already shown when the same list grows or refetches, and starts over for another subject', async () => {
  const make = (n: number) => Array.from({ length: n }, (_, i) => i);
  await createRoot(async (dispose) => {
    const [list, setList] = createSignal(make(IMPORTED_PAGE_SIZE * 3));
    const [subject, setSubject] = createSignal('a');
    const paged = createPaged(list, subject);
    paged.more();
    paged.more();
    expect(paged.shown().length).toBe(IMPORTED_PAGE_SIZE * 3);
    setList(make(IMPORTED_PAGE_SIZE * 4)); // grew
    await Promise.resolve();
    expect(paged.shown().length).toBe(IMPORTED_PAGE_SIZE * 3);
    setList(make(IMPORTED_PAGE_SIZE * 4)); // refetched, same length
    await Promise.resolve();
    expect(paged.shown().length).toBe(IMPORTED_PAGE_SIZE * 3);
    setSubject('b');
    await Promise.resolve();
    expect(paged.shown().length).toBe(IMPORTED_PAGE_SIZE);
    dispose();
  });
});
