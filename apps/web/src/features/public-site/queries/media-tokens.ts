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
