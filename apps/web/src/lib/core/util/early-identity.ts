/**
 * The identity answer that index.html asks for while the bundle downloads
 * (see `sameOriginEarlyIdentity` in vite.base.ts). The app's own identity
 * request takes it once, so the account gate does not wait for the bundle to
 * run and then for a round trip. The answer is used only when it still belongs
 * to the page's account: a later sign-in, switch or token reset, a changed
 * login flag, an old answer, or a request that carries its own token all go to
 * the network.
 */
type EarlyIdentity = {
  url: string;
  promise: Promise<Response>;
  /** The login flag when the page asked. */
  login: boolean;
  at: number;
};

declare global {
  interface Window {
    __earlyIdentity?: EarlyIdentity;
  }
}

/** An early answer older than this is never used. */
export const EARLY_IDENTITY_MAX_AGE_MS = 30_000;

type Guard = () => { sessionIsFirst: boolean; login: boolean };
let guard: Guard | undefined;

/** The account state at the moment the app asks; registered by the user-info query. */
export function setEarlyIdentityGuard(next: Guard): void {
  guard = next;
}

const requestUrl = (input: RequestInfo | URL): string =>
  input instanceof Request ? input.url : String(input);

/** Wraps `window.fetch` once; a no-op when the page did not ask early. */
export function installEarlyIdentity(): void {
  if (typeof window === 'undefined' || !window.__earlyIdentity) return;
  const original = window.fetch;
  window.fetch = function fetchWithEarlyIdentity(input, init) {
    const early = window.__earlyIdentity;
    if (!early) return original.call(this, input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const sameUrl =
      new URL(requestUrl(input), location.href).href ===
      new URL(early.url, location.href).href;
    if (!sameUrl || method !== 'GET') return original.call(this, input, init);
    // Whatever happens next, this answer is spent.
    window.__earlyIdentity = undefined;
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    const state = guard?.();
    const usable =
      state !== undefined &&
      state.sessionIsFirst &&
      state.login === early.login &&
      Date.now() - early.at <= EARLY_IDENTITY_MAX_AGE_MS &&
      !headers.has('authorization');
    if (!usable) return original.call(this, input, init);
    return early.promise.catch(() => original.call(this, input, init));
  };
}
