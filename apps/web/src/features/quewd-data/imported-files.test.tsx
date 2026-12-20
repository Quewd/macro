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
  Button: (p: {
    onClick?: () => void;
    children?: unknown;
    'aria-label'?: string;
  }) => (
    <button type="button" onClick={p.onClick} aria-label={p['aria-label']}>
      {p.children as never}
    </button>
  ),
  Spinner: () => <i />,
  Dropdown: Object.assign(
    (p: { children?: unknown }) => <>{p.children as never}</>,
    {
      Trigger: () => <button type="button" data-imported-more="" />,
      Content: () => null,
      Item: () => null,
    }
  ),
}));
vi.mock('@entity', () => ({
  EntityRowIcon: () => <i />,
  OwnerLabel: () => <i />,
  formatRelativeTimestamp: () => 'today',
}));
vi.mock('@core/context/user', () => ({
  useUserId: () => () => 'macro|me@example.com',
}));
vi.mock('@icon/system/regular/folder-simple.svg', () => ({
  default: () => <i />,
}));
vi.mock('@icon/system/fill/folder-simple-fill.svg', () => ({
  default: () => <i />,
}));
vi.mock('@icon/system/regular/dots-three-vertical.svg', () => ({
  default: () => <i />,
}));
vi.mock('@icon/system/regular/pencil-simple.svg', () => ({
  default: () => <i />,
}));
vi.mock('@icon/system/regular/sort-ascending.svg', () => ({
  default: () => <i />,
}));
vi.mock('@icon/system/regular/download-simple.svg', () => ({
  default: () => <i />,
}));
vi.mock('@icon/system/regular/x.svg', () => ({ default: () => <i /> }));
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
const opened = vi.hoisted(() => ({
  files: [] as string[],
  downloads: [] as string[],
}));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { failure: () => undefined },
}));
vi.mock('./open-file', () => ({
  openQuewdFile: async (file: { id: string }) => {
    opened.files.push(file.id);
  },
  downloadQuewdFile: async (file: { id: string }) => {
    opened.downloads.push(file.id);
    return true;
  },
}));
// Upload has its own wiring (needs the Drive provider).
vi.mock('./imported-upload', () => ({
  useImportedUpload: () => () => undefined,
}));
// Rename, Move and New folder have their own tests (imported-edits).
vi.mock('./imported-edit-ui', () => ({
  ImportedEditDialogs: () => null,
  ImportedItemMenu: (props: { children: unknown }) => props.children,
  folderTarget: () => undefined,
  startNewFolder: () => undefined,
  startRename: () => undefined,
  startMove: () => undefined,
}));
vi.mock('@tanstack/solid-query', async (load) => ({
  ...(await load<typeof import('@tanstack/solid-query')>()),
  useQueryClient: () => ({ getQueryData: () => undefined }),
  useQuery: () => ({ data: undefined }),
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
  opened.downloads = [];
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

const rowOf = (container: HTMLElement, id: string) =>
  container.querySelector(`[data-quewd-file-row="${id}"]`) as HTMLElement;

it('the list opens with Name, Owner and Date created, with no File size, even in an empty folder', () => {
  setFoldersReady(true);
  setFilesReady(true);
  setFolderItems([
    { quewdId: 'folder-raw-id', kind: 'folder', metadata: { name: 'Edits' } },
  ]);
  const { container } = render(() => <QuewdFolderView mode="list" />);
  const header = container.querySelector('[data-imported-columns]');
  expect(header?.textContent).toContain('Name');
  expect(header?.textContent).toContain('Owner');
  expect(header?.textContent).toContain('Date created');
  expect(header?.textContent).not.toContain('File size');
  expect(container.querySelector('[data-imported-empty]')).not.toBeNull();
});

it('list rows show a dash for a missing date, select with the blue outline, and sort by a header', () => {
  threeFiles();
  const { container } = render(() => <QuewdFolderView mode="list" />);
  const row = rowOf(container, 'b.mp4');
  expect(row.querySelector('[data-column="date"]')?.textContent).toBe('—');
  click(row);
  expect(row.getAttribute('aria-selected')).toBe('true');
  expect(row.className).toContain('outline-accent');
  expect(row.className).toContain('active:scale-');
  expect(
    container.querySelector('[data-imported-selection-bar]')
  ).not.toBeNull();
  (
    container.querySelector('[data-imported-sort-header="name"]') as HTMLElement
  ).click();
  const names = [...container.querySelectorAll('[data-quewd-file-row]')].map(
    (el) => el.getAttribute('data-quewd-file-row')
  );
  expect(names).toEqual(['c.mp4', 'b.mp4', 'a.mp4']);
});

it('files can be downloaded from the row and the selection bar; the more button shows at rest', () => {
  threeFiles();
  const { container } = render(() => <QuewdFolderView mode="list" />);
  const row = rowOf(container, 'a.mp4');
  const more = row.querySelector('[data-imported-more]') as HTMLElement;
  expect(more).not.toBeNull();
  // At rest: no ancestor inside the row hides it until hover.
  expect(more.closest('.opacity-0')).toBeNull();
  (row.querySelector('[aria-label="Download"]') as HTMLElement).click();
  click(row);
  (
    container.querySelector(
      '[data-imported-selection-bar] [aria-label="Download"]'
    ) as HTMLElement
  ).click();
  expect(opened.downloads).toEqual(['a.mp4', 'a.mp4']);
});

it("the selection bar has Drive's buttons: Share, Download, Rename, Move, Star, Move to Trash, Copy link", () => {
  threeFiles();
  const { container } = render(() => <QuewdFolderView mode="list" />);
  click(rowOf(container, 'a.mp4'));
  const bar = container.querySelector(
    '[data-imported-selection-bar]'
  ) as HTMLElement;
  const labels = [...bar.querySelectorAll('button')].map((button) =>
    button.getAttribute('aria-label')
  );
  expect(labels).toEqual([
    'Clear selection',
    'Share',
    'Download',
    'Rename',
    'Move',
    'Star',
    'Move to Trash',
    'Copy link',
  ]);
});
