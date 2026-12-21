import { SERVER_HOSTS } from '@core/constant/servers';
import { hasLoginCookie } from '@core/util/cookies';
import { fetchWithToken } from '@core/util/fetchWithToken';
import type { ObjectLike } from '@core/util/result';
import { safeFetch } from '@core/util/safeFetch';
import type {
  ShareAccess,
  ShareComment,
  ShareDownload,
  ShareResponse,
} from '../core/share-model';

const base = (token: string) =>
  `${SERVER_HOSTS['agent-harness']}/quewd/share/${encodeURIComponent(token)}`;

/** An old review link's files; a 404 means V2 does not have that link. */
export function readShare(token: string) {
  return safeFetch<ShareResponse>(
    `${SERVER_HOSTS['agent-harness']}/quewd/share/${encodeURIComponent(token)}`,
    { method: 'GET', credentials: 'omit' }
  );
}

/** What a guest with the link sees: everyone's comments on the video. */
export function readShareComments(token: string) {
  return safeFetch<ShareComment[]>(`${base(token)}/comments`, {
    method: 'GET',
    credentials: 'omit',
  });
}

/** A guest's comment: a name and what they say, at a moment or on the whole video. */
export function addShareComment(
  token: string,
  comment: { name: string; body: string; atSeconds: number | null }
) {
  return safeFetch<ShareComment>(`${base(token)}/comments`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(comment),
  });
}

/** Approve: final. Download opens once the server has it. */
export function approveShare(token: string, name: string, note?: string) {
  return safeFetch<null>(`${base(token)}/approve`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, note: note || null }),
  });
}

/** Ask for changes, saying what; refused (409) once approved. */
export function requestShareRevisions(
  token: string,
  name: string,
  note: string
) {
  return safeFetch<null>(`${base(token)}/revisions`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, note }),
  });
}

/**
 * Signed in, the request carries the person's token so the owner is known
 * (they download without approving); signed out it is a plain guest. A
 * stale sign-in the server refuses falls back to asking as a guest.
 */
async function asViewer<T extends ObjectLike>(url: string) {
  const asGuest = () =>
    safeFetch<T>(url, { method: 'GET', credentials: 'omit' });
  if (!hasLoginCookie()) return asGuest();
  const signedIn = await fetchWithToken<T>(url, { method: 'GET' });
  if (signedIn.isOk()) return signedIn;
  return asGuest();
}

export function readShareAccess(token: string) {
  return asViewer<ShareAccess>(`${base(token)}/access`);
}

/** A short-lived link to the file; 403 before approval. */
export function readShareDownload(token: string) {
  return asViewer<ShareDownload>(`${base(token)}/download`);
}
