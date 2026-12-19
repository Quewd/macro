import { SERVER_HOSTS } from '@core/constant/servers';
import { fetchWithToken } from '@core/util/fetchWithToken';
import { ThrownResultError, throwOnErr } from '@core/util/result';
import type { QuewdItem } from './model';

const host: string = SERVER_HOSTS['cognition-service'];

/** One search answer: a file or a folder, with the folder path it sits in. */
export type QuewdSearchHit = {
  quewdId: string;
  kind: 'file' | 'folder';
  metadata: Record<string, unknown>;
  /** A folder's own path, or the path of the folder a file is in. */
  path?: string | null;
};
export type QuewdSearchType =
  | 'video'
  | 'image'
  | 'audio'
  | 'document'
  | 'folder';
export const QUEWD_SEARCH_TYPES: QuewdSearchType[] = [
  'video',
  'image',
  'audio',
  'document',
  'folder',
];

/** A move or rename. A folder moves by `path`, a file by `folderId`. */
export type QuewdChange = {
  quewdId: string;
  name?: string;
  folderId?: string;
  path?: string;
  /** Undo of New folder: hide the empty folder (never deleted). */
  hidden?: boolean;
  /** Star or unstar. Only the app's own mark. */
  starred?: boolean;
  /** Move to Trash (true) or restore (false). Hides only; never deletes. */
  trashed?: boolean;
};

export type QuewdDriveApi = {
  search(
    q: string,
    type: QuewdSearchType | undefined,
    cursor?: string
  ): Promise<{ results: QuewdSearchHit[]; nextCursor?: string | null }>;
  /** All or nothing: every change lands, or none does. */
  edit(
    changes: QuewdChange[]
  ): Promise<{ items: QuewdItem[]; descendants: number }>;
  createFolder(name: string, parentFolderId?: string): Promise<QuewdItem>;
  /** Starred files and folders. */
  starred(): Promise<{ items: QuewdItem[] }>;
  /** What was moved to Trash (hidden, never deleted). */
  trash(): Promise<{ items: QuewdItem[] }>;
};

/** The server refused: another folder is already in that place. */
export const FOLDER_TAKEN = 'FOLDER_TAKEN';
export const folderTaken = () =>
  new ThrownResultError([{ code: FOLDER_TAKEN, message: 'folder taken' }]);

const send = <T extends object>(path: string, init: RequestInit) =>
  throwOnErr(
    async () =>
      await fetchWithToken<T, typeof FOLDER_TAKEN>(`${host}${path}`, {
        ...init,
        errorResponseHandler: async (response) =>
          response.status === 409
            ? { code: FOLDER_TAKEN, message: 'folder taken' }
            : {
                code: 'HTTP_ERROR',
                message: `HTTP error! status: ${response.status}`,
              },
      })
  );

const live: QuewdDriveApi = {
  search: (q, type, cursor) => {
    const params = new URLSearchParams({ q, limit: '50' });
    if (type) params.set('type', type);
    if (cursor) params.set('cursor', cursor);
    return send(`/quewd/search?${params}`, { method: 'GET' });
  },
  edit: (changes) =>
    send('/quewd/items/edit', {
      method: 'POST',
      body: JSON.stringify({ changes }),
    }),
  starred: () => send('/quewd/starred', { method: 'GET' }),
  trash: () => send('/quewd/trash', { method: 'GET' }),
  createFolder: (name, parentFolderId) =>
    send('/quewd/folders', {
      method: 'POST',
      body: JSON.stringify(
        parentFolderId ? { name, parentFolderId } : { name }
      ),
    }),
};

let api = live;
/** The library server: search, move, rename, new folder. Never deletes. */
export const quewdDrive = (): QuewdDriveApi => api;
/** For the browser test page only: answers from its own rows. */
export function replaceQuewdDrive(next: QuewdDriveApi) {
  api = next;
}
