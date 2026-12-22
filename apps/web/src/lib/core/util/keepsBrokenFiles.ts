/**
 * Whether this browser engine can keep a script file cut off mid-download in
 * the tab's memory, where reloading the page never replaces it: WebKit, which
 * is every browser on iPhone and iPad, Safari on the Mac, and the desktop
 * app's web view. Only a fresh load (see FRESH_PARAM) or a new tab clears it.
 * Chromium and Firefox load such a file again on reload.
 */
export function keepsBrokenFiles(
  userAgent: string = typeof navigator === 'undefined'
    ? ''
    : navigator.userAgent,
  maxTouchPoints: number = typeof navigator === 'undefined'
    ? 0
    : navigator.maxTouchPoints
): boolean {
  // Every browser on iOS and iPadOS is WebKit, whatever it calls itself;
  // iPadOS reports a Mac with touch.
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return true;
  return (
    /AppleWebKit/.test(userAgent) &&
    !/Chrome|Chromium|CriOS|Edg|OPR|Android|Firefox|FxiOS/.test(userAgent)
  );
}
