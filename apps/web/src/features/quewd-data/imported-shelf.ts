import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import {
  type QueryClient,
  queryOptions,
  useQuery,
} from '@tanstack/solid-query';
import { createEffect, createMemo, createSignal } from 'solid-js';
import { FOLDER_TOO_BIG, quewdFolderZip } from './api';
import { quewdDrive } from './drive-api';
import { applyChanges } from './imported-edits';
import type { QuewdItem } from './model';

const STARRED_OPTIONS = queryOptions({
  queryKey: ['quewd', 'starred'],
  queryFn: async () => (await quewdDrive().starred()).items,
  staleTime: 60_000,
  refetchOnWindowFocus: false,
});

const TRASH_OPTIONS = queryOptions({
  queryKey: ['quewd', 'trash'],
  queryFn: async () => (await quewdDrive().trash()).items,
  staleTime: 30_000,
  refetchOnWindowFocus: false,
});

/** The starred rows, read once per page and shared by every row. */
export function useQuewdStarred() {
  const query = useQuery(() => STARRED_OPTIONS);
  return {
    items: (): QuewdItem[] => query.data ?? [],
    ready: () => query.isSuccess,
  };
}

/** What the person moved to Trash. */
export function useQuewdTrash() {
  const query = useQuery(() => TRASH_OPTIONS);
  return {
    items: (): QuewdItem[] => query.data ?? [],
    ready: () => query.isSuccess,
  };
}

const [starredIds, setStarredIds] = createSignal<ReadonlySet<string>>(
  new Set()
);

/** Mounted once per page: keeps the star marks every row reads. */
export function useStarMarks() {
  const starred = useQuewdStarred();
  const ids = createMemo(() => new Set(starred.items().map((i) => i.quewdId)));
  createEffect(() => setStarredIds(ids()));
}

/** Whether the row with this library id is starred. */
export const isImportedStarred = (id: string) => starredIds().has(id);

/** Stars or unstars a file or folder. Only this app's mark. */
export async function setImportedStar(
  client: QueryClient,
  quewdId: string,
  on: boolean
) {
  // Marks show at once; the answer re-reads the list.
  const before = starredIds();
  setStarredIds((ids) => {
    const next = new Set(ids);
    if (on) next.add(quewdId);
    else next.delete(quewdId);
    return next;
  });
  try {
    await applyChanges(client, [{ quewdId, starred: on }]);
  } catch {
    // Put the mark back as it was, then read the real list.
    setStarredIds(before);
    toast.failure(t('drive.importedStarFailed'));
    await client.invalidateQueries({ queryKey: ['quewd', 'starred'] });
  }
}

/** Moves to Trash (hides; deletes nothing) or restores. */
export async function setImportedTrashed(
  client: QueryClient,
  quewdId: string,
  name: string,
  on: boolean
) {
  try {
    await applyChanges(client, [{ quewdId, trashed: on }]);
    toast.success(
      on
        ? t('drive.importedTrashed', { name })
        : t('drive.importedRestored', { name })
    );
  } catch {
    toast.failure(
      on ? t('drive.importedTrashFailed') : t('drive.importedRestoreFailed')
    );
  }
}

/** Moves several items to Trash in one change, with one message. */
export async function trashImportedMany(
  client: QueryClient,
  items: readonly { quewdId: string; name: string }[]
) {
  const [first] = items;
  if (!first) return;
  try {
    await applyChanges(
      client,
      items.map((item) => ({ quewdId: item.quewdId, trashed: true }))
    );
    toast.success(
      items.length === 1
        ? t('drive.importedTrashed', { name: first.name })
        : t('drive.importedTrashedMany', { count: items.length })
    );
  } catch {
    toast.failure(t('drive.importedTrashFailed'));
  }
}

/** Downloads a folder as one zip, or says why it cannot. */
export async function downloadImportedFolder(id: string, name: string) {
  toast.success(t('drive.folderZipPreparing', { name }));
  const result = await quewdFolderZip(id);
  if (result.isErr()) {
    toast.failure(
      result.error.some((error) => error.code === FOLDER_TOO_BIG)
        ? t('drive.folderZipTooBig')
        : t('drive.folderZipFailed')
    );
    return;
  }
  const url = URL.createObjectURL(
    new Blob([result.value as BlobPart], { type: 'application/zip' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.zip`;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
