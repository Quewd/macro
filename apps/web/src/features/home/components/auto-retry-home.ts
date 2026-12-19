import { createEffect, onCleanup } from 'solid-js';

const RETRY_DELAYS_MS = [1500, 4000, 10000];

/**
 * Retries Home's load a few times when it fails. The first requests after a
 * fresh sign-in on a phone can fail at the transport; the person should land
 * on Home, not on an error that needs a tap.
 */
export function useAutoRetryHome(
  error: () => unknown,
  refresh: () => Promise<unknown> | void
) {
  let attempt = 0;
  createEffect(() => {
    if (!error()) {
      attempt = 0;
      return;
    }
    const delay = RETRY_DELAYS_MS[attempt];
    if (delay === undefined) return;
    const timer = setTimeout(() => {
      attempt += 1;
      void Promise.resolve(refresh()).catch(() => {});
    }, delay);
    onCleanup(() => clearTimeout(timer));
  });
}
