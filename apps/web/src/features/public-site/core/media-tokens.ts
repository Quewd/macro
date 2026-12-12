/**
 * The bundled public data holds media addresses without their signatures:
 * `{{t}}` stands where the media CDN token goes. V2's image proxy service
 * hands out the tokens (`GET /public-media/explore`); these put them in.
 */

export const TOKEN_SLOT = '{{t}}';
const SLOT_PATTERN = /\{\{t\}\}/;
const SCOPED = /^\/_t\/\{\{t\}\}\/(cms\/m4k-v\d+\/[^/]+\/)/;

/** Tokens by subject: a file key (`?t=`) or a folder scope (`/_t/`). */
export interface MediaTokens {
  expires: number;
  tokens: Record<string, string>;
}

/** The subject a slotted address is signed for, or null if it has no slot. */
export function mediaSubject(url: string): string | null {
  if (!SLOT_PATTERN.test(url)) return null;
  const path = url.replace(/^https:\/\/[^/]+/, '').split('?')[0] ?? '';
  const scoped = SCOPED.exec(path);
  if (scoped?.[1]) return decodeURIComponent(scoped[1]);
  return path.slice(1).split('/').map(decodeURIComponent).join('/');
}

/** The address with its token, or null when there is no token for it. */
export function signMediaUrl(url: string, tokens: MediaTokens): string | null {
  const subject = mediaSubject(url);
  if (subject === null) return url;
  const token = tokens.tokens[subject];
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
