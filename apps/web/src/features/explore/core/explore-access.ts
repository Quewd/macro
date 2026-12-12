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

/** True when a signed-out visitor must sign up before opening this link. */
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

/** Remembers the item a visitor picked, so Explore can bring them back to it. */
export function parkExploreReturn(href: string): void {
  sessionStorage.setItem(RETURN_KEY, href);
}

/** Reads and clears the item parked by {@link parkExploreReturn}. */
export function takeExploreReturn(): string | null {
  const href = sessionStorage.getItem(RETURN_KEY);
  if (href !== null) sessionStorage.removeItem(RETURN_KEY);
  return href;
}
