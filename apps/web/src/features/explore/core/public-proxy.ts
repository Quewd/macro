/**
 * The same-origin path the V2 web server forwards to quewd.com's public,
 * read-only Explore endpoints (scripts/quewd-public-proxy.ts). Only the paths
 * in QUEWD_PUBLIC_PATHS cross it, and only as GET without cookies.
 */
export const QUEWD_PUBLIC_PROXY_PREFIX = '/__quewd_public';

export const QUEWD_PUBLIC_PATHS: readonly string[] = [
  '/api/commerce/catalog',
  '/api/commerce/portfolio',
];
