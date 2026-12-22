// Runs in the app's windows before the page (src/media_permission.rs).
//
// The runtime must answer a capture request at once, but macOS only answers
// after the person has read its prompt. So ask macOS first and start the
// capture once it has answered; after that the question returns at once.
(() => {
  const devices = navigator.mediaDevices;
  if (!devices?.getUserMedia) return;
  const capture = devices.getUserMedia.bind(devices);
  // Screen sharing goes through getUserMedia too and has its own permission.
  const isDevice = (wanted) =>
    Boolean(wanted) && wanted.mandatory?.chromeMediaSource !== 'desktop';
  devices.getUserMedia = async (constraints) => {
    const audio = isDevice(constraints?.audio);
    const video = isDevice(constraints?.video);
    if (audio || video) {
      try {
        await window.__TAURI_INTERNALS__.invoke('quewd_media_access', {
          audio,
          video,
        });
      } catch {
        // The capture itself reports what is wrong.
      }
    }
    return capture(constraints);
  };
})();
