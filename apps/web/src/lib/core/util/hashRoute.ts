/**
 * The route of a native app's page, which it keeps in the hash: the path is
 * only the address of the page that holds it (`/app/` when the desktop app
 * shows the live site). Undefined on the website, which routes by path.
 */
export function hashRoute(
  location: Pick<Location, 'hash'>
): string | undefined {
  return location.hash.startsWith('#/') ? location.hash.slice(1) : undefined;
}

/** The website's path for the page at `location`, for a link to share. */
export function webPagePath(
  location: Pick<Location, 'pathname' | 'search' | 'hash'>
): string {
  const route = hashRoute(location);
  return route === undefined
    ? `${location.pathname}${location.search}`
    : `/app${route}`;
}
