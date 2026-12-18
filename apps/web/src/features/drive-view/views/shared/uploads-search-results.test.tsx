import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query';
import { afterEach, expect, it, vi } from 'vitest';

const openEntity = vi.hoisted(() => vi.fn());
// One item uploaded in the app; the imported library has nothing.
const handbook = vi.hoisted(() => ({
  id: 'doc-handbook',
  name: 'Employee Handbook.pdf',
  type: 'document',
}));

vi.mock('../../context/drive-context', () => ({
  useDriveView: () => ({ actions: { openEntity } }),
}));
vi.mock('./use-drive-display-items', () => ({
  useDriveDisplayItems: () => ({
    items: () => [
      { id: handbook.id, entity: handbook, isFolder: false, subfolderCount: 0 },
    ],
  }),
}));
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
vi.mock('@app/features/drive-view/thumbnails/drive-thumbnail', () => ({
  DriveThumbnail: () => <i />,
}));
vi.mock('@app/features/quewd-data/imported-edit-ui', () => ({
  ImportedEditDialogs: () => null,
  ImportedItemMenu: (props: { children: unknown }) => props.children,
}));
vi.mock('@app/features/quewd-data/imported-files', () => ({
  quewdTypeLabel: () => 'Document',
}));
vi.mock('@app/features/quewd-data/imported-media', () => ({
  quewdFileAsEntity: () => ({}),
}));
vi.mock('@app/features/quewd-data/open-file', () => ({
  openQuewdFile: async () => undefined,
}));
vi.mock('@app/features/quewd-data/sounds-open', () => ({
  openQuewdFolder: () => undefined,
  setAssetsFoldersOpen: () => undefined,
}));

import { replaceQuewdDrive } from '@app/features/quewd-data/drive-api';
import { QuewdSearchView } from '@app/features/quewd-data/imported-search';
import { UploadsSearchResults } from './uploads-search-results';

afterEach(cleanup);

it('an item only uploaded in the app is found, and one click opens it', async () => {
  replaceQuewdDrive({
    search: async () => ({ results: [], nextCursor: null }),
    edit: async () => ({ items: [], descendants: 0 }),
    createFolder: async () => {
      throw new Error('not used');
    },
  });
  render(() => (
    <QueryClientProvider client={new QueryClient()}>
      <QuewdSearchView
        query="handbook"
        onLeave={() => undefined}
        uploads={<UploadsSearchResults onLeave={() => undefined} />}
      />
    </QueryClientProvider>
  ));
  expect(
    await screen.findByText('Nothing in the library matches.')
  ).toBeTruthy();
  const row = screen.getByTitle('Employee Handbook.pdf');
  expect(screen.getByText('Your uploads')).toBeTruthy();
  fireEvent.click(row);
  expect(openEntity).toHaveBeenCalledTimes(1);
  expect(openEntity.mock.calls[0][0]).toBe(handbook);
});
