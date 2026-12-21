/**
 * A review link: `/review/<file id>`, the id from the old quewd.com link. As
 * on the old site, the link of any draft opens the newest one.
 */

export type ReviewKind = 'video' | 'image' | 'audio' | 'other';

const reviewPath = (id: string, version?: number) =>
  `/review/${encodeURIComponent(id)}${version ? `?v=${version}` : ''}`;

/** The app's own link for one file; the desktop app opens the same route. */
export const desktopReviewLink = (id: string, version?: number) =>
  `quewd://${reviewPath(id, version)}`;

/** Where sign-in returns to. */
export const signInPath = (id: string, version?: number) =>
  `/login?redirect=${encodeURIComponent(reviewPath(id, version))}`;

/**
 * Where a review link goes before asking the server anything: sign-in for a
 * browser that never signed in (asking first only earns a 401 and a failed
 * token refresh), nowhere for a signed-in one.
 */
export const signedOutRedirect = (
  signedIn: boolean,
  id: string,
  version?: number
): string | undefined => (signedIn ? undefined : signInPath(id, version));

/** `?v=N` from a review link: one draft instead of the newest. */
export const wantedVersion = (search: string): number | undefined => {
  const value = Number(new URLSearchParams(search).get('v'));
  return Number.isInteger(value) && value > 0 ? value : undefined;
};

export type Version = { number: number; fileId: string };

/** The drafts of this file's stack, oldest first; none when it has no stack. */
export function versions(stack: unknown): Version[] {
  if (!Array.isArray(stack)) return [];
  return stack
    .flatMap((entry): Version[] =>
      Array.isArray(entry) &&
      typeof entry[0] === 'number' &&
      typeof entry[1] === 'string'
        ? [{ number: entry[0], fileId: entry[1] }]
        : []
    )
    .sort((a, b) => a.number - b.number);
}

/** The asked draft, else (none asked, or no such number) the newest. */
export const pickVersion = (stack: Version[], wanted?: number) =>
  stack.find((entry) => entry.number === wanted) ?? stack.at(-1);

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

/**
 * Try the app from a Mac browser or an Android phone, never inside the app.
 * An iPhone or iPad opens the app by its universal link instead: a custom
 * link with no app installed shows an error there.
 */
export const shouldOfferDesktop = (env: {
  inApp: boolean;
  userAgent: string;
  touchPoints: number;
}) =>
  !env.inApp &&
  ((/Macintosh/.test(env.userAgent) && env.touchPoints <= 1) ||
    /Android/.test(env.userAgent));

/** `1:05` or `1:02:03`: a moment of the video as people write it. */
export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Comments by moment, general ones (no moment) last, ties by age. */
export function byMoment<
  T extends { atSeconds: number | null; createdAt: number },
>(comments: T[]): T[] {
  return [...comments].sort((a, b) => {
    if (a.atSeconds === null && b.atSeconds === null)
      return a.createdAt - b.createdAt;
    if (a.atSeconds === null) return 1;
    if (b.atSeconds === null) return -1;
    return a.atSeconds - b.atSeconds || a.createdAt - b.createdAt;
  });
}

/**
 * Where a video stands with its client, on the client's page and the
 * owner's: approval is final; revisions can repeat (round counts them).
 */
export type DecisionStatus =
  | { kind: 'open' }
  | { kind: 'revisions'; by: string; note: string; round: number }
  | { kind: 'approved'; by: string; note: string | null };

/** The owner's view: approval wins, else the newest request for revisions. */
export function clientStatus(
  decisions: readonly {
    decision: 'approved' | 'revisions';
    name: string;
    note: string | null;
    createdAt: number;
  }[]
): DecisionStatus {
  const approved = decisions.find((d) => d.decision === 'approved');
  if (approved)
    return { kind: 'approved', by: approved.name, note: approved.note };
  const requests = decisions
    .filter((d) => d.decision === 'revisions')
    .sort((a, b) => b.createdAt - a.createdAt);
  const newest = requests[0];
  if (!newest) return { kind: 'open' };
  return {
    kind: 'revisions',
    by: newest.name,
    note: newest.note ?? '',
    round: requests.length,
  };
}
