/**
 * Whether this page is being torn down (reload, full navigation, tab close).
 *
 * The browser cancels every request still in flight then, and each surfaces
 * as a network failure ("Failed to fetch"). Nothing failed: the page is
 * leaving. Loggers check this so an unload does not flood the console with
 * errors that describe no fault.
 */
let unloading = false;

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    unloading = true;
  });
  // A page restored from the back/forward cache is live again.
  window.addEventListener('pageshow', () => {
    unloading = false;
  });
}

export function pageUnloading(): boolean {
  return unloading;
}
