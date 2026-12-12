/**
 * The same-origin path the V2 web server forwards to quewd.com's public,
 * read-only Explore endpoints (scripts/quewd-public-proxy.ts). Only the exact
 * reads in QUEWD_PUBLIC_READS (path plus query) cross it, as GET without cookies.
 */
export const QUEWD_PUBLIC_PROXY_PREFIX = '/__quewd_public';

export const QUEWD_CATALOG_READ = '/api/commerce/catalog';
export const QUEWD_PORTFOLIO_READ = '/api/commerce/portfolio?scope=all';

export const QUEWD_PUBLIC_READS: readonly string[] = [
  QUEWD_CATALOG_READ,
  QUEWD_PORTFOLIO_READ,
];
