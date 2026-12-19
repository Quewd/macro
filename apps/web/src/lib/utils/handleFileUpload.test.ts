import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  uploadFiles: vi.fn(),
  refreshSoup: vi.fn(async () => {}),
  refreshFolders: vi.fn(async () => {}),
}));
vi.mock('@app/lib/i18n', () => ({ t: (key: string) => key }));
vi.mock('@components/app/split-layout/layout', () => ({
  useSplitLayout: () => ({
    replaceOrInsertSplit: vi.fn(),
    openWithSplit: vi.fn(),
  }),
}));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { success: vi.fn(), failure: vi.fn() },
}));
vi.mock('@core/constant/allBlocks', () => ({ fileTypeToBlockName: vi.fn() }));
vi.mock('@core/util/upload', () => ({ uploadFiles: mocks.uploadFiles }));
vi.mock('@icon/system/regular/arrow-square-out.svg', () => ({ default: {} }));
vi.mock('@icon/system/regular/folder.svg', () => ({ default: {} }));
vi.mock('@queries/history/history', () => ({ refetchHistory: vi.fn() }));
vi.mock('@queries/soup/graphql/active-queries', () => ({
  refreshActiveGraphqlSoupQueries: mocks.refreshSoup,
}));
vi.mock('@queries/storage/graphql-folders', () => ({
  refreshActiveGraphqlFoldersQueries: mocks.refreshFolders,
}));
vi.mock('@macro-inc/observability', () => ({
  Telemetry: { captureContext: () => ({}) },
}));

import { useHandleFileUpload } from './handleFileUpload';

beforeEach(() => vi.clearAllMocks());

it('refreshes the open Assets lists once files are uploaded, so a folder that was empty shows them', async () => {
  mocks.uploadFiles.mockResolvedValue([
    { failed: false, pending: false, type: 'document', documentId: 'd1' },
  ]);
  await useHandleFileUpload({ projectId: 'p1' })([], false);
  expect(mocks.refreshSoup).toHaveBeenCalledTimes(1);
  expect(mocks.refreshFolders).toHaveBeenCalledTimes(1);
});

it('does not refresh when every upload failed', async () => {
  mocks.uploadFiles.mockResolvedValue([{ failed: true }]);
  await useHandleFileUpload({ projectId: 'p1' })([], false);
  expect(mocks.refreshSoup).not.toHaveBeenCalled();
});
