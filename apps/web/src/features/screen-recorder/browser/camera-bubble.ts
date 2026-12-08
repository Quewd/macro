import { cameraBubbleRect, centerSquare } from '../core/recording';

const FRAMES_PER_SECOND = 30;

function playing(track: MediaStreamTrack): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([track]);
  video.play().catch(() => {});
  return video;
}

/**
 * Calls `tick` at the frame rate. Timers on the page slow to once a second
 * when the app is behind the window being recorded; a worker's do not.
 */
function everyFrame(tick: () => void): () => void {
  const interval = Math.round(1000 / FRAMES_PER_SECOND);
  try {
    const source = URL.createObjectURL(
      new Blob([`setInterval(() => postMessage(0), ${interval})`], {
        type: 'text/javascript',
      })
    );
    const worker = new Worker(source);
    let fallback: number | undefined;
    worker.onmessage = tick;
    // A worker the page is not allowed to run reports it here, not by throwing.
    worker.onerror = () => {
      fallback ??= window.setInterval(tick, interval);
    };
    return () => {
      worker.terminate();
      URL.revokeObjectURL(source);
      if (fallback !== undefined) window.clearInterval(fallback);
    };
  } catch {
    const timer = window.setInterval(tick, interval);
    return () => window.clearInterval(timer);
  }
}

/**
 * One video track of the screen with the camera drawn over it as a round
 * picture. The caller still owns and stops the two source tracks.
 */
export function composeCameraBubble(
  screen: MediaStreamTrack,
  camera: MediaStreamTrack
): { track: MediaStreamTrack; release: () => void } {
  const screenVideo = playing(screen);
  const cameraVideo = playing(camera);
  const canvas = document.createElement('canvas');
  const settings = screen.getSettings();
  canvas.width = settings.width ?? 1280;
  canvas.height = settings.height ?? 720;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable');

  const draw = () => {
    // A shared window can be resized while it is recorded.
    if (
      screenVideo.videoWidth &&
      (screenVideo.videoWidth !== canvas.width ||
        screenVideo.videoHeight !== canvas.height)
    ) {
      canvas.width = screenVideo.videoWidth;
      canvas.height = screenVideo.videoHeight;
    }
    context.drawImage(screenVideo, 0, 0, canvas.width, canvas.height);
    if (!cameraVideo.videoWidth) return;
    const bubble = cameraBubbleRect(canvas.width, canvas.height);
    const crop = centerSquare(cameraVideo.videoWidth, cameraVideo.videoHeight);
    const radius = bubble.size / 2;
    context.save();
    context.beginPath();
    context.arc(bubble.x + radius, bubble.y + radius, radius, 0, Math.PI * 2);
    context.clip();
    // Mirrored, as people expect to see themselves.
    context.translate(bubble.x + bubble.size, bubble.y);
    context.scale(-1, 1);
    context.drawImage(
      cameraVideo,
      crop.x,
      crop.y,
      crop.size,
      crop.size,
      0,
      0,
      bubble.size,
      bubble.size
    );
    context.restore();
  };

  const stopDrawing = everyFrame(draw);
  const [track] = canvas.captureStream(FRAMES_PER_SECOND).getVideoTracks();
  if (!track) {
    stopDrawing();
    throw new Error('Canvas capture returned no video track');
  }
  return {
    track,
    release: () => {
      stopDrawing();
      track.stop();
      screenVideo.srcObject = null;
      cameraVideo.srcObject = null;
    },
  };
}
