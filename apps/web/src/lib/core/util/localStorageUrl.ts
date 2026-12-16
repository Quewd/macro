/** Where the local stack serves LocalStack (S3) to the app. */
const LOCAL_STORAGE_PREFIX = '/local-storage/';

/**
 * A local-stack storage URL, moved onto the page's own origin when the app
 * reaches its backend through that origin.
 *
 * The local stack signs storage URLs for its HTTPS proxy
 * (`LOCAL_AWS_PUBLIC_URL`, e.g. https://localhost:8090/local-storage). The
 * desktop app in development loads from Vite (http://localhost:3009), which
 * proxies `/local-storage` to that same proxy, but the native HTTP client may
 * only reach `http://localhost:*`, so an upload to the signed origin is
 * refused ("url not allowed on the configured scope"). Through the page
 * origin the request reaches the same proxy with the same Host, so the
 * signature still holds.
 *
 * Every other URL, and every URL outside a same-origin local backend, is
 * returned unchanged.
 */
export function localStorageUrlForPage(
  url: string,
  context: { sameOriginBackend: boolean; pageOrigin: string | undefined }
): string {
  if (!context.sameOriginBackend || !context.pageOrigin) return url;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (
    !parsed.pathname.startsWith(LOCAL_STORAGE_PREFIX) ||
    parsed.origin === context.pageOrigin ||
    !isLoopback(parsed.hostname)
  ) {
    return url;
  }
  return `${context.pageOrigin}${parsed.pathname}${parsed.search}`;
}

export function isLoopback(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    /^127(\.\d{1,3}){3}$/.test(hostname) ||
    hostname === '[::1]'
  );
}

/** The running app's context for `localStorageUrlForPage`. */
export function pageStorageContext() {
  return {
    sameOriginBackend:
      import.meta.env.VITE_LOCAL_BACKEND_ORIGIN === 'same-origin',
    pageOrigin: globalThis.location?.origin,
  };
}
