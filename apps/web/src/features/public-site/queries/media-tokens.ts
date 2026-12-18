import { SERVER_HOSTS } from '@core/constant/servers';
import { safeFetch } from '@core/util/safeFetch';
import type { MediaTokens } from '../core/media-tokens';

/** Explore's public media signatures from V2's image proxy service. */
export const MEDIA_TOKENS_URL = `${SERVER_HOSTS['image-proxy-service']}/public-media/explore`;

/** The tokens; the service lets the browser cache them for 3 hours. */
export function readMediaTokens() {
  return safeFetch<MediaTokens>(MEDIA_TOKENS_URL, {
    method: 'GET',
    credentials: 'omit',
    retry: { maxTries: 2, delay: 500 },
  });
}

/**
 * The signed addresses stay the same for as long as the same answer is used,
 * so the browser's cache of every poster and loop keeps hitting. The service
 * signs for 7 days; one answer is reused until a day of that is left.
 */
const STORE_KEY = 'quewd:explore-media-tokens:v1';
const MIN_REMAINING_SECONDS = 24 * 60 * 60;

interface Stored {
  url: string;
  tokens: MediaTokens;
}

export function storedMediaTokens(nowMs = Date.now()): MediaTokens | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Stored;
    if (stored.url !== MEDIA_TOKENS_URL) return null;
    const left = stored.tokens.expires - nowMs / 1000;
    return left > MIN_REMAINING_SECONDS ? stored.tokens : null;
  } catch {
    return null;
  }
}

export function storeMediaTokens(tokens: MediaTokens): void {
  try {
    globalThis.localStorage?.setItem(
      STORE_KEY,
      JSON.stringify({ url: MEDIA_TOKENS_URL, tokens } satisfies Stored)
    );
  } catch {
    // Private mode or a full disk: the next visit asks again.
  }
}
