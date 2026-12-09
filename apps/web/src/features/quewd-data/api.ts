import { SERVER_HOSTS } from '@core/constant/servers';
import { fetchWithToken } from '@core/util/fetchWithToken';
import type { QuewdItem, QuewdKind } from './model';

const host: string = SERVER_HOSTS['cognition-service'];

/** Link rows of one kind for the signed-in person. Read-only. */
export function listQuewdItems(kind: QuewdKind) {
  return fetchWithToken<{ items: QuewdItem[] }>(
    `${host}/quewd/items?kind=${kind}`,
    { method: 'GET' }
  );
}

/** Read quewd.com again and update the link rows. Never writes to quewd.com. */
export function syncQuewd() {
  return fetchWithToken<{
    created: number;
    updated: number;
    unchanged: number;
    removed: number;
  }>(`${host}/quewd/sync`, { method: 'POST' });
}

/** A fresh signed URL for a linked file, fetched when it is opened. */
export function quewdFileUrl(fileId: string) {
  return fetchWithToken<{ url: string }>(
    `${host}/quewd/file-url?fileId=${encodeURIComponent(fileId)}`,
    { method: 'GET' }
  );
}
