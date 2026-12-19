/**
 * Which provider buttons the sign-in page offers. The auth service reports a
 * provider as set up once it has a real OAuth client (`/login/sso/providers`),
 * so a button appears by itself when its provider is configured.
 */
export type SignInProviders = {
  google: boolean;
  microsoft: boolean;
  /** Apple sign-in is set up; an older auth service omits it, which counts as off. */
  apple: boolean;
};

export const NO_SIGN_IN_PROVIDERS: SignInProviders = {
  google: false,
  microsoft: false,
  apple: false,
};

/** Until the auth service answers, or if it cannot, only email is offered. */
export async function fetchSignInProviders(
  authHost: string,
  fetchFn: (url: string) => Promise<Response> = fetch
): Promise<SignInProviders> {
  try {
    const response = await fetchFn(`${authHost}/login/sso/providers`);
    if (!response.ok) return NO_SIGN_IN_PROVIDERS;
    const body: unknown = await response.json();
    if (
      !body ||
      typeof body !== 'object' ||
      !('google' in body) ||
      !('microsoft' in body) ||
      typeof body.google !== 'boolean' ||
      typeof body.microsoft !== 'boolean'
    )
      return NO_SIGN_IN_PROVIDERS;
    return {
      google: body.google,
      microsoft: body.microsoft,
      apple: 'apple' in body && body.apple === true,
    };
  } catch {
    return NO_SIGN_IN_PROVIDERS;
  }
}

/**
 * A local stack stands emulators in for Google and Microsoft. Their hosted
 * pages answer on the stack's own machine only, so a browser there gets both
 * buttons; anywhere else they follow the auth service. The desktop and phone
 * apps load from a `localhost` origin of their own, so they always follow it.
 */
export function offeredSignInProviders(
  configured: SignInProviders,
  hostname: string,
  insideApp = false
): SignInProviders {
  if (insideApp) return configured;
  const sameMachine =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost');
  return sameMachine
    ? { google: true, microsoft: true, apple: configured.apple }
    : configured;
}
