import { SERVER_HOSTS } from '@core/constant/servers';
import { safeFetch } from '@core/util/safeFetch';
import type { ShareResponse } from '../core/share-model';

/** An old review link's files; a 404 means V2 does not have that link. */
export function readShare(token: string) {
  return safeFetch<ShareResponse>(
    `${SERVER_HOSTS['agent-harness']}/quewd/share/${encodeURIComponent(token)}`,
    { method: 'GET', credentials: 'omit' }
  );
}
