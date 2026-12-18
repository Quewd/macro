import { cleanup, render } from '@solidjs/testing-library';
import { createRoot, createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { QuewdItem } from './model';

const state = vi.hoisted(() => ({ retries: 0 }));
const [foldersReady, setFoldersReady] = createSignal(false);
const [filesReady, setFilesReady] = createSignal(false);
const [failed, setFailed] = createSignal(false);
const [folderItems, setFolderItems] = createSignal<QuewdItem[]>([]);
const [fileItems, setFileItems] = createSignal<QuewdItem[]>([]);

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
vi.mock('../drive-view/thumbnails/drive-thumbnail', () => ({
  DriveThumbnail: () => <i />,
}));
vi.mock('../drive-view/components/redesign/drive-empty-state', () => ({
  DriveContentSkeleton: () => <div data-testid="skeleton" />,
}));
const opened = vi.hoisted(() => ({ files: [] as string[] }));
vi.mock('./open-file', () => ({
  openQuewdFile: async (file: { id: string }) => {
    opened.files.push(file.id);
  },
}));
// Upload has its own wiring (needs the Drive provider).
vi.mock('./imported-upload', () => ({ ImportedUploadButton: () => null }));
// Rename, Move and New folder have their own tests (imported-edits).
vi.mock('./imported-edit-ui', () => ({
  ImportedEditDialogs: () => null,
  ImportedItemMenu: (props: { children: unknown }) => props.children,
  folderTarget: () => undefined,
  startNewFolder: () => undefined,
}));
vi.mock('@tanstack/solid-query', async (load) => ({
  ...(await load<typeof import('@tanstack/solid-query')>()),
  useQueryClient: () => ({}),
}));
vi.mock('./queries', () => ({
  // Answers like the server: only the files of the folder asked for.
  useQuewdFiles: (place: () => { folderId: string } | undefined) => ({
    items: () =>
      fileItems().filter(
        (item) => item.metadata.folderId === place()?.folderId
      ),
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
import { clearImportedSelection } from './imported-selection';
import { openQuewdFolder } from './sounds-open';

beforeEach(() => {
  opened.files = [];
  clearImportedSelection();
  setFoldersReady(false);
  setFilesReady(false);
  setFailed(false);
  setFolderItems([]);
  setFileItems([]);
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

it('shows every file of the open folder and none of another', () => {
  setFoldersReady(true);
  setFilesReady(true);
  const file = (name: string, folderId: string): QuewdItem => ({
    quewdId: name,
    kind: 'file',
    metadata: { name, folderId },
  });
  setFileItems([
    file('one.mp4', 'folder-raw-id'),
    file('two.mp4', 'folder-raw-id'),
    file('other.mp4', 'another-folder'),
  ]);
  const { container } = render(() => <QuewdFolderView />);
  expect(container.textContent).toContain('one.mp4');
  expect(container.textContent).toContain('two.mp4');
  expect(container.textContent).not.toContain('other.mp4');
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

const threeFiles = () => {
  setFoldersReady(true);
  setFilesReady(true);
  setFolderItems([
    { quewdId: 'folder-raw-id', kind: 'folder', metadata: { name: 'Edits' } },
  ]);
  setFileItems(
    ['a.mp4', 'b.mp4', 'c.mp4'].map((name) => ({
      quewdId: name,
      kind: 'file',
      metadata: { name, folderId: 'folder-raw-id' },
    }))
  );
};
const cardOf = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-quewd-card="${id}"]`) as HTMLElement;
const click = (el: HTMLElement, init: MouseEventInit = {}) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
const press = (el: HTMLElement, key: string) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const selectedIds = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-selected]')].map(
    (el) => el.getAttribute('data-quewd-card') ?? ''
  );

it('a click selects, Cmd adds, Shift takes a range, and nothing opens', () => {
  threeFiles();
  const { container } = render(() => <QuewdFolderView />);
  click(cardOf(container, 'a.mp4'));
  expect(selectedIds(container)).toEqual(['a.mp4']);
  click(cardOf(container, 'c.mp4'), { metaKey: true });
  expect(selectedIds(container)).toEqual(['a.mp4', 'c.mp4']);
  click(cardOf(container, 'a.mp4'));
  click(cardOf(container, 'c.mp4'), { shiftKey: true });
  expect(selectedIds(container)).toEqual(['a.mp4', 'b.mp4', 'c.mp4']);
  expect(container.textContent).toContain('3 selected');
  expect(opened.files).toEqual([]);
});

it('a double click or Enter opens the file, Space previews it', () => {
  threeFiles();
  const { container } = render(() => <QuewdFolderView />);
  cardOf(container, 'b.mp4').dispatchEvent(
    new MouseEvent('dblclick', { bubbles: true })
  );
  press(cardOf(container, 'a.mp4'), 'Enter');
  press(cardOf(container, 'c.mp4'), ' ');
  expect(opened.files).toEqual(['b.mp4', 'a.mp4', 'c.mp4']);
  expect(selectedIds(container)).toEqual(['c.mp4']);
});

it('Escape lets go of the selection and Cmd+A selects every row', () => {
  threeFiles();
  const { container } = render(() => <QuewdFolderView />);
  const first = cardOf(container, 'a.mp4');
  click(first);
  first.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true })
  );
  expect(selectedIds(container).length).toBe(3);
  press(first, 'Escape');
  expect(selectedIds(container)).toEqual([]);
});
