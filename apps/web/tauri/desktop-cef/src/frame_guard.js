// Runs first in every document, in every frame. A frame showing a page of the
// live site has the same origin as the app around it, so its scripts could call
// native commands through `window.top`. The app never frames its own site, so
// such a page is stopped before any of its scripts run. Frames of other origins
// cannot reach `window.top`, and the app's own blob: and srcdoc frames are not
// pages of the site.
(() => {
  if (window.top === window || location.origin !== 'https://quewd.com') return;
  if (location.protocol !== 'https:') return;
  window.stop();
  location.replace('about:blank');
})();
