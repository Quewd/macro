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

/** Where imported files are shown: in one folder, or in no listed folder. */
export type QuewdFilePlace = { folderId: string } | 'loose';

/**
 * The imported files of one place. A server from before these parameters
 * answers with every file and no `scoped`.
 */
export function listQuewdFilesIn(place: QuewdFilePlace) {
  const where =
    place === 'loose'
      ? 'loose=true'
      : `folderId=${encodeURIComponent(place.folderId)}`;
  return fetchWithToken<{ items: QuewdItem[]; scoped?: boolean }>(
    `${host}/quewd/items?kind=file&${where}`,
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

/**
 * A fresh signed URL for an old-site file delivered in a marketplace order,
 * for either party of that order (signed through the seller's link).
 */
export function quewdOrderFileUrl(orderId: string, fileId: string) {
  return fetchWithToken<{ url: string }>(
    `${host}/quewd/order-file-url?orderId=${encodeURIComponent(orderId)}&fileId=${encodeURIComponent(fileId)}`,
    { method: 'GET' }
  );
}

/** A fresh signed URL for a linked file, fetched when it is opened. */
export function quewdFileUrl(fileId: string) {
  return fetchWithToken<{ url: string }>(
    `${host}/quewd/file-url?fileId=${encodeURIComponent(fileId)}`,
    { method: 'GET' }
  );
}

/** One comment on a video's review page. */
export type ReviewComment = {
  id: string;
  /** Where in the video it is about; none for a general comment. */
  atSeconds: number | null;
  body: string;
  /** Seconds since 1970. */
  createdAt: number;
  /** The name a guest typed; none for the owner's own comment. */
  authorName?: string | null;
};

/** The owner's comments on one file, by moment, general ones last. */
export function listReviewComments(fileId: string) {
  return fetchWithToken<ReviewComment[]>(
    `${host}/quewd/review-comments?fileId=${encodeURIComponent(fileId)}`,
    { method: 'GET' }
  );
}

/** Add a comment, optionally pinned to a moment of the video. */
export function addReviewComment(
  fileId: string,
  body: string,
  atSeconds: number | null
) {
  return fetchWithToken<ReviewComment>(`${host}/quewd/review-comments`, {
    method: 'POST',
    body: JSON.stringify({ fileId, body, atSeconds }),
  });
}

/** Delete one of the owner's comments. */
export function deleteReviewComment(id: string) {
  return fetchWithToken<object>(
    `${host}/quewd/review-comments/${encodeURIComponent(id)}`,
    { method: 'DELETE' }
  );
}

/** A guest's decision on a link the owner sent. */
export type ReviewDecision = {
  decision: 'approved' | 'revisions';
  name: string;
  note: string | null;
  /** Seconds since 1970. */
  createdAt: number;
};

/** Every decision guests made on the owner's file, newest first. */
export function listReviewDecisions(fileId: string) {
  return fetchWithToken<ReviewDecision[]>(
    `${host}/quewd/review-decisions?fileId=${encodeURIComponent(fileId)}`,
    { method: 'GET' }
  );
}

/** What a link opens: one file, or one folder (its files, up to 50). */
export type ShareTarget = { fileId: string } | { folderId: string };

/** A link a guest opens: one file (comments and approval) or a folder's files. */
export function createReviewShare(target: ShareTarget) {
  return fetchWithToken<{
    token: string;
    fileCount: number;
    truncated: boolean;
  }>(`${host}/quewd/review-shares`, {
    method: 'POST',
    body: JSON.stringify(target),
  });
}

export const FOLDER_TOO_BIG = 'FOLDER_TOO_BIG';

/** A folder and everything in it as one zip; 413 when over the server's cap. */
export function quewdFolderZip(folderId: string) {
  return fetchWithToken<Uint8Array, typeof FOLDER_TOO_BIG>(
    `${host}/quewd/folder-zip?folderId=${encodeURIComponent(folderId)}`,
    {
      method: 'GET',
      errorResponseHandler: async (response) =>
        response.status === 413
          ? { code: FOLDER_TOO_BIG, message: 'folder too big' }
          : {
              code: 'HTTP_ERROR',
              message: `HTTP error! status: ${response.status}`,
            },
    }
  );
}
