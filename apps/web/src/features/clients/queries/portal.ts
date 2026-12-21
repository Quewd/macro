import { SERVER_HOSTS } from '@core/constant/servers';
import { fetchWithToken } from '@core/util/fetchWithToken';
import { throwOnErr } from '@core/util/result';
import { safeFetch } from '@core/util/safeFetch';
import { queryOptions } from '@tanstack/solid-query';
import type { PortalView } from '../core/clients-model';

const OWNER_HOST = SERVER_HOSTS['cognition-service'];
// The public review page reads through this host too (`public-site/queries/share.ts`).
const PUBLIC_HOST = SERVER_HOSTS['agent-harness'];

export type PortalLinkStatus = {
  live: boolean;
  createdAt: number | null;
  /** The client's folder the live link shows, e.g. `Clients/acme`. */
  folderPath: string | null;
};

/** Whether one of the owner's clients has a live portal link. */
export function readPortalStatus(brandId: string) {
  return fetchWithToken<PortalLinkStatus>(
    `${OWNER_HOST}/quewd/portal-links?brandId=${encodeURIComponent(brandId)}`,
    { method: 'GET' }
  );
}

/** Makes the client's portal link, turning any older one off. */
export function makePortalLink(brandId: string) {
  return fetchWithToken<{ token: string; folderPath: string }>(
    `${OWNER_HOST}/quewd/portal-links`,
    { method: 'POST', body: JSON.stringify({ brandId }) }
  );
}

/** Turns the client's portal link off, and every review link it opened. */
export function turnOffPortalLink(brandId: string) {
  return fetchWithToken<object>(
    `${OWNER_HOST}/quewd/portal-links/${encodeURIComponent(brandId)}`,
    { method: 'DELETE' }
  );
}

export const portalStatusOptions = (brandId: string) =>
  queryOptions({
    queryKey: ['quewd', 'portal-link', brandId],
    queryFn: async () =>
      await throwOnErr(async () => await readPortalStatus(brandId)),
  });

const publicBase = (token: string) =>
  `${PUBLIC_HOST}/quewd/portal/${encodeURIComponent(token)}`;

/** What the client sees; a 404 means the link is unknown or turned off. */
export function readPortal(token: string) {
  return safeFetch<PortalView>(publicBase(token), {
    method: 'GET',
    credentials: 'omit',
  });
}

/** The review link of one of the client's files (`/share/<token>`). */
export function openPortalFile(token: string, fileId: string) {
  return safeFetch<{ token: string }>(`${publicBase(token)}/review`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileId }),
  });
}
