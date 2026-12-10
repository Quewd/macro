import { deviceLooksOffline } from './connectivity';

/** Shown when the server's text is not something a person should read. */
export const GENERIC_ERROR_MESSAGE =
  'Something went wrong on our end. Try again in a moment.';

/** Shown when a request failed because the device has no connection. */
export const OFFLINE_ERROR_MESSAGE =
  'You’re offline. Check your connection and try again.';

/**
 * What each browser's fetch throws when the request never reached a server:
 * Chrome, Safari, Firefox, and the native apps' own network monitor.
 */
const NETWORK_FAILURE_PATTERNS = [
  /^Failed to fetch\b/i,
  /^Load failed\b/i,
  /^NetworkError when attempting to fetch resource/i,
  /^Native network path unavailable\b/i,
];

const TECHNICAL_PATTERNS = [
  /HTTP error/i,
  /status:?\s*\d{3}/i,
  /\b(TypeError|SyntaxError|ReferenceError|RangeError)\b/,
  /\bat \S+:\d+/,
  /^\s*[{[]/,
  /\b(ECONN\w+|ETIMEDOUT|ENOTFOUND)\b/,
  /\b(sqlx|tokio|reqwest|serde|panicked)\b/i,
  /\bundefined\b|\bnull\b/,
];

/**
 * Words an error for a toast. Plain, short server text passes through; raw
 * transport or stack detail is swapped for the shared generic message (the
 * caller keeps the original for logs).
 */
export function friendlyError(
  message: string | undefined | null,
  fallback: string = GENERIC_ERROR_MESSAGE
): string {
  const text = message?.trim();
  if (text && NETWORK_FAILURE_PATTERNS.some((pattern) => pattern.test(text)))
    return OFFLINE_ERROR_MESSAGE;
  if (deviceLooksOffline()) return OFFLINE_ERROR_MESSAGE;
  if (!text || text.length > 160) return fallback;
  if (TECHNICAL_PATTERNS.some((pattern) => pattern.test(text))) return fallback;
  return text;
}
