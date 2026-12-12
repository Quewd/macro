/** The query keys of invite and referral links: those visitors land on /welcome. */
const WELCOME_KEYS = ['referral_code', 'referral', 'token', 'invite'] as const;

/**
 * Whether a signed-out web visitor with this query goes to /welcome rather
 * than the public Explore landing. Ad and tracking queries (utm_*, fbclid,
 * gclid) still land on Explore.
 */
export function goesToWelcome(queryString: string): boolean {
  const params = new URLSearchParams(queryString);
  return WELCOME_KEYS.some((key) => params.has(key));
}
