import { ROUTER_BASE_CONCAT } from '@app/constants/routerBase';
import { hashRoute } from './hashRoute';

/**
 * Sign-in with the page to return to: `/welcome?next=<this page>`. The path
 * is base-relative so the router resolves it, and sign-in reopens it after.
 */
export function signInPathForCurrentPage(
  location: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location
): string {
  const base = ROUTER_BASE_CONCAT.slice(0, -1);
  const path = location.pathname.startsWith(`${base}/`)
    ? location.pathname.slice(base.length)
    : location.pathname;
  const here = hashRoute(location) ?? `${path}${location.search}`;
  return here === '/' || here === ''
    ? '/welcome'
    : `/welcome?next=${encodeURIComponent(here)}`;
}
