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

/**
 * Call right before this page starts a full navigation of its own (sign-out's
 * `location.href`, a reload). Until the next document commits, the page is
 * still live, and a `history.back()` made then would cancel that navigation:
 * the browser keeps the old page, signed out locally but still showing the
 * app. Code that steps history checks `pageUnloading()` first.
 */
export function beginPageUnload(): void {
  unloading = true;
}
