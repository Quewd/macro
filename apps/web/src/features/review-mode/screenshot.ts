import { toPng } from 'html-to-image';
import { REVIEW_HOST_ID } from './element-info';

const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('screenshot image failed to load'));
    img.src = src;
  });
}

function pageBackground(): string {
  for (const el of [document.body, document.documentElement]) {
    const bg = getComputedStyle(el).backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') return bg;
  }
  return '#ffffff';
}

/**
 * PNG of the visible window (rendered from the DOM, not a desktop capture)
 * with the commented element outlined and the comment number badged on it.
 */
export async function captureWithOutline(
  el: Element,
  number: number
): Promise<string> {
  const rect = el.getBoundingClientRect();
  const width = window.innerWidth;
  const height = window.innerHeight;
  // The clone replays CSS animations from their first frame (fade-ins render
  // blank), so freeze them to their resting styles while it is built.
  const freeze = document.createElement('style');
  freeze.textContent =
    '*,*::before,*::after{animation:none!important;transition:none!important}';
  document.head.append(freeze);
  // The clone copies computed styles while it is built; once no node has been
  // visited for a moment it is done, so give the live page its animations back.
  let lastVisit = performance.now();
  const release = setInterval(() => {
    if (performance.now() - lastVisit > 150) {
      freeze.remove();
      clearInterval(release);
    }
  }, 40);
  const shoot = (fallback: boolean) =>
    toPng(document.documentElement, {
      // Retry for pages html-to-image trips on (cross-origin images and fonts,
      // blocked stylesheets): skip font embedding and blank unreadable images.
      ...(fallback
        ? { skipFonts: true, imagePlaceholder: TRANSPARENT_PIXEL }
        : {}),
      width,
      height,
      pixelRatio: 1,
      cacheBust: false,
      backgroundColor: pageBackground(),
      // The clone renders with scripts off, so <noscript> fallbacks would show.
      filter: (node) => {
        lastVisit = performance.now();
        return (
          !(node instanceof HTMLElement && node.id === REVIEW_HOST_ID) &&
          !(node instanceof HTMLElement && node.tagName === 'NOSCRIPT')
        );
      },
      style: {
        transform: `translate(${-window.scrollX}px, ${-window.scrollY}px)`,
        transformOrigin: 'top left',
      },
    });
  let raw: string;
  try {
    raw = await shoot(false).catch(() => shoot(true));
  } finally {
    clearInterval(release);
    freeze.remove();
  }
  const img = await loadImage(raw);
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(img, 0, 0);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ff2d55';
  ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
  ctx.fillStyle = '#ff2d55';
  ctx.beginPath();
  ctx.arc(rect.x, rect.y, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), rect.x, rect.y);
  return canvas.toDataURL('image/png');
}
