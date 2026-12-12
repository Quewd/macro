/**
 * The bundled public data holds media addresses without their signatures:
 * `{{t}}` marks an address that needs one. V2's image proxy service hands out
 * a presigned storage address per subject (`GET /public-media/explore`);
 * these swap each slotted address for it.
 */

export const TOKEN_SLOT = '{{t}}';
const SLOT_PATTERN = /\{\{t\}\}/;
const SCOPED = /^\/_t\/\{\{t\}\}\/(cms\/m4k-v\d+\/[^/]+\/)/;

/**
 * V2's presigned address by subject (`urls`; HLS has none), or the guest
 * tokens the bundle shipped with (`tokens`, put in the `{{t}}` slot).
 */
export interface MediaTokens {
  expires: number;
  urls?: Record<string, string>;
  tokens?: Record<string, string>;
}

/** The subject a slotted address is signed for, or null if it has no slot. */
export function mediaSubject(url: string): string | null {
  if (!SLOT_PATTERN.test(url)) return null;
  const path = url.replace(/^https:\/\/[^/]+/, '').split('?')[0] ?? '';
  const scoped = SCOPED.exec(path);
  if (scoped?.[1]) return decodeURIComponent(scoped[1]);
  return path.slice(1).split('/').map(decodeURIComponent).join('/');
}

/** The presigned address, or null when the service signed nothing for it. */
export function signMediaUrl(url: string, tokens: MediaTokens): string | null {
  const subject = mediaSubject(url);
  if (subject === null) return url;
  const presigned = tokens.urls?.[subject];
  if (presigned) return presigned;
  const token = tokens.tokens?.[subject];
  return token ? url.replace(SLOT_PATTERN, token) : null;
}

/** Every slotted address in a value (srcsets included) signed; unknown ones become null. */
export function signMedia<T>(value: T, tokens: MediaTokens): T {
  const walk = (entry: unknown): unknown => {
    if (typeof entry === 'string') {
      if (!SLOT_PATTERN.test(entry)) return entry;
      if (!entry.includes(' ') && !entry.includes(','))
        return signMediaUrl(entry, tokens);
      return entry.replace(
        /https:\/\/[^\s,]+/g,
        (url) => signMediaUrl(url, tokens) ?? url
      );
    }
    if (Array.isArray(entry)) return entry.map(walk);
    if (entry && typeof entry === 'object')
      return Object.fromEntries(
        Object.entries(entry).map(([key, inner]) => [key, walk(inner)])
      );
    return entry;
  };
  return walk(value) as T;
}
