/** A review link: `/review/<file id>`, the id from the old quewd.com link. */

export type ReviewKind = 'video' | 'image' | 'audio' | 'other';

/** The app's own link for one file; the desktop app opens the same route. */
export const desktopReviewLink = (id: string) =>
  `quewd:///review/${encodeURIComponent(id)}`;

/** Where sign-in returns to. */
export const signInPath = (id: string) =>
  `/login?next=${encodeURIComponent(`/review/${encodeURIComponent(id)}`)}`;

const KINDS: Record<string, ReviewKind> = {
  mp4: 'video',
  mov: 'video',
  m4v: 'video',
  webm: 'video',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  aac: 'audio',
};

/** How to show a signed address, from the stored object's extension. */
export function reviewKind(url: string): ReviewKind {
  const path = url.split('?')[0] ?? '';
  const name = path.slice(path.lastIndexOf('/') + 1);
  // A key without an extension is still most likely a video.
  if (!name.includes('.')) return 'video';
  return KINDS[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'other';
}

/** Hand over to the desktop app only from a Mac browser, not inside the app. */
export const shouldOfferDesktop = (env: {
  inApp: boolean;
  userAgent: string;
  touchPoints: number;
}) => !env.inApp && /Macintosh/.test(env.userAgent) && env.touchPoints <= 1;
