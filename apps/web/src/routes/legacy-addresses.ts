import {
  EXTERNAL_VIEW_PATH,
  LIST_VIEW_PATHS,
} from '@app/lib/constants/list-views';

/**
 * The old site's app addresses and the page each now lives on (site audit
 * #14, 2026-12-21). An address with no page of its own yet goes Home, never
 * to "This page is not here".
 */
const LEGACY_ADDRESSES: Record<string, string> = {
  assets: LIST_VIEW_PATHS.documents,
  library: LIST_VIEW_PATHS.documents,
  drive: LIST_VIEW_PATHS.documents,
  messages: LIST_VIEW_PATHS.channels,
  inbox: LIST_VIEW_PATHS.channels,
  clients: LIST_VIEW_PATHS.companies,
  requests: '/orders',
  creators: '/explore',
  community: '/explore',
  trending: '/explore',
  connect: EXTERNAL_VIEW_PATH,
  studio: LIST_VIEW_PATHS.home,
  image: LIST_VIEW_PATHS.home,
  video: LIST_VIEW_PATHS.home,
  audio: LIST_VIEW_PATHS.home,
  tools: LIST_VIEW_PATHS.home,
  qapture: LIST_VIEW_PATHS.home,
  api: LIST_VIEW_PATHS.home,
};

/**
 * Where an old app address now goes, as a path under the app's router base;
 * undefined for any other address (a real 404 stays one). `base` is the
 * router base (`/app` on the web, `/` in the desktop app).
 */
export function legacyAddressTarget(
  pathname: string,
  base: string
): string | undefined {
  const prefix = base === '/' ? '/' : `${base}/`;
  if (!pathname.startsWith(prefix)) return undefined;
  const first = pathname.slice(prefix.length).split('/')[0]?.toLowerCase();
  if (!first || !Object.hasOwn(LEGACY_ADDRESSES, first)) return undefined;
  return LEGACY_ADDRESSES[first];
}
