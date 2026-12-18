import { SERVER_HOSTS } from '@core/constant/servers';
import { safeFetch } from '@core/util/safeFetch';
import type { ShareComment, ShareResponse } from '../core/share-model';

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

export function approveShare(token: string, name: string) {
  return safeFetch<null>(`${base(token)}/approve`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}
