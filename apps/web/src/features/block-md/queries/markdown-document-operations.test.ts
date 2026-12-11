import { beforeEach, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({ fetchCachedSnapshot: vi.fn() }));
vi.mock('@service-storage/client', () => ({ storageServiceClient: storage }));
vi.mock('@queries/history/history', () => ({ refetchHistory: vi.fn() }));

import { rememberCreatedDocument } from '@core/util/created-documents';
import { loadMarkdownCachedSnapshot } from './markdown-document-operations';

beforeEach(() => storage.fetchCachedSnapshot.mockReset());

// A document this tab just created has no cached snapshot on the server yet:
// asking answered 404 on every new document.
it('does not ask for the cached snapshot of a document this tab created', async () => {
  rememberCreatedDocument('doc-new');
  expect(await loadMarkdownCachedSnapshot('doc-new')).toBeUndefined();
  expect(storage.fetchCachedSnapshot).not.toHaveBeenCalled();
});
