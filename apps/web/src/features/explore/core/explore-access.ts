import { QUEWD_ORIGIN } from './explore-model';

/**
 * quewd.com pages a visitor cannot use without an account: creating in Studio,
 * starting an order, a custom order message, and applying as talent. Browsing
 * work, gigs and Connect stays open.
 */
const ACCOUNT_PATHS = [
  '/studio',
  '/actors/offer',
  '/messages',
  '/talent/apply',
];

/**
 * True when a signed-out visitor must sign up before opening this link. V2's
 * own public pages (an app path: /portfolio, /p/:handle, /services/..., /auth/..., /share/...)
 * are always open.
 */
export function needsAccount(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  if (url.origin !== QUEWD_ORIGIN) return false;
  return ACCOUNT_PATHS.some(
    (path) => url.pathname === path || url.pathname.startsWith(`${path}/`)
  );
}

const RETURN_KEY = 'quewd:explore-return';

/** A parked item older than this is stale: the visitor left Sign up some other way. */
export const RETURN_TTL_MS = 15 * 60 * 1000;

/**
 * One item on the page: its link and which of the links to that page it is,
 * so two items opening the same page stay apart.
 */
export function exploreItemKey(href: string, nth: number): string {
  return `${nth}|${href}`;
}

/** The link and position {@link exploreItemKey} packed. */
export function parseExploreItemKey(
  key: string
): { href: string; nth: number } | null {
  const bar = key.indexOf('|');
  const nth = Number(key.slice(0, bar));
  if (bar < 1 || !Number.isInteger(nth) || nth < 0) return null;
  return { href: key.slice(bar + 1), nth };
}

/** Remembers the item a visitor picked, so Explore can bring them back to it. */
export function parkExploreReturn(key: string, now = Date.now()): void {
  sessionStorage.setItem(RETURN_KEY, JSON.stringify({ key, at: now }));
}

/** Reads and clears the item parked by {@link parkExploreReturn}, if still fresh. */
export function takeExploreReturn(now = Date.now()): string | null {
  const raw = sessionStorage.getItem(RETURN_KEY);
  if (raw === null) return null;
  sessionStorage.removeItem(RETURN_KEY);
  let parked: unknown;
  try {
    parked = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    typeof parked !== 'object' ||
    parked === null ||
    !('key' in parked) ||
    !('at' in parked) ||
    typeof parked.key !== 'string' ||
    typeof parked.at !== 'number'
  )
    return null;
  return now - parked.at <= RETURN_TTL_MS ? parked.key : null;
}
