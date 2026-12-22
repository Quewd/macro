import { ResultAsync } from 'neverthrow';

/**
 * What build the server hands out now, compared with the one this page runs,
 * and repair of app files the browser keeps in a broken state.
 *
 * Every build's index.html names its own hashed entry scripts, so two pages
 * of one build have the same list and a new release has a different one. Only
 * script elements count: the running page gains preload and stylesheet links
 * as screens load, which the served index.html never has.
 */

const ENTRY_SCRIPT = /\/app\/[^?#]*-[A-Za-z0-9_-]{8}\.m?js$/;
const APP_FILE = /\/app\/[^?#]*-[A-Za-z0-9_-]{8}\.(?:m?js|css)$/;

/** The hashed entry scripts an index.html loads, sorted; one string per build. */
export function appShellFingerprint(doc: ParentNode): string {
  const urls = new Set<string>();
  for (const element of doc.querySelectorAll<HTMLElement>('script[src]')) {
    const url = element.getAttribute('src');
    if (!url) continue;
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    if (ENTRY_SCRIPT.test(path)) urls.add(path);
  }
  return [...urls].sort().join(' ');
}

/** The fingerprint of the page that is running. */
export function runningShellFingerprint(): string {
  return appShellFingerprint(document);
}

/**
 * The fingerprint of the index.html the server serves now, read past every
 * cache, or undefined when it can't be read (offline, a server error, or no
 * hashed files in the answer, as in development).
 */
export async function servedShellFingerprint(
  fetchImpl: typeof fetch = fetch
): Promise<string | undefined> {
  const html = await ResultAsync.fromPromise(
    readServedIndex(fetchImpl),
    () => ({ kind: 'unreadable' as const })
  );
  if (html.isErr() || html.value === undefined) return;
  const doc = new DOMParser().parseFromString(html.value, 'text/html');
  return appShellFingerprint(doc) || undefined;
}

async function readServedIndex(
  fetchImpl: typeof fetch
): Promise<string | undefined> {
  const response = await fetchImpl('/app/', {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { accept: 'text/html' },
  });
  return response.ok ? await response.text() : undefined;
}

/**
 * The build the server serves now when it is not this page's, as its
 * fingerprint; undefined when it is this page's build or can't be told.
 */
export async function newerBuildServed(
  running: string = runningShellFingerprint(),
  served: () => Promise<string | undefined> = servedShellFingerprint
): Promise<string | undefined> {
  if (!running) return;
  const current = await served();
  return current !== undefined && current !== running ? current : undefined;
}

const scriptOrStyle = (type: string) =>
  /javascript|ecmascript|text\/css|wasm/.test(type);

/**
 * A server that answers a missing app file with index.html lets the browser
 * keep that page under the file's name, and a page of this build then fails
 * to load it until that copy expires. Finds this page's app files whose kept
 * copy is not a script or style and loads them again from the server.
 * Returns how many it replaced.
 */
export async function repairBrokenAppFiles(
  urls: readonly string[] = loadedAppFileUrls(),
  fetchImpl: typeof fetch = fetch
): Promise<number> {
  const repaired = await Promise.all(
    urls.map(async (url) => {
      // Throws when nothing is kept: nothing to repair then.
      const kept = await ResultAsync.fromPromise(
        fetchImpl(url, { cache: 'only-if-cached', mode: 'same-origin' }),
        () => ({ kind: 'not-kept' as const })
      );
      if (kept.isErr()) return false;
      const type = kept.value.headers.get('content-type') ?? '';
      if (kept.value.ok && scriptOrStyle(type)) return false;
      const fresh = await ResultAsync.fromPromise(
        fetchImpl(url, { cache: 'reload', mode: 'same-origin' }),
        () => ({ kind: 'offline' as const })
      );
      // The server still answering with a page is no repair.
      return (
        fresh.isOk() &&
        fresh.value.ok &&
        scriptOrStyle(fresh.value.headers.get('content-type') ?? '')
      );
    })
  );
  return repaired.filter(Boolean).length;
}

/** The app's hashed files this page asked for so far. */
function loadedAppFileUrls(): string[] {
  if (typeof performance === 'undefined') return [];
  const urls = new Set<string>();
  for (const entry of performance.getEntriesByType('resource')) {
    const { pathname, origin } = new URL(entry.name, location.href);
    if (origin === location.origin && APP_FILE.test(pathname)) {
      urls.add(entry.name);
    }
  }
  return [...urls];
}

/** Removes caches and workers left by the retired app-shell service worker. */
export async function retireLegacyServiceWorker(): Promise<void> {
  await ResultAsync.fromPromise(unregisterWorkers(), () => ({
    kind: 'unavailable' as const,
  }));
  await ResultAsync.fromPromise(deleteLegacyCaches(), () => ({
    kind: 'unavailable' as const,
  }));
}

async function unregisterWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((r) => r.unregister()));
}

async function deleteLegacyCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  const names = await caches.keys();
  await Promise.all(
    names
      .filter(
        (name) =>
          name.startsWith('macro-shell-') || name.startsWith('macro-assets-')
      )
      .map((name) => caches.delete(name))
  );
}

/** The longest a reload waits for repairs; a weak signal must not hang it. */
export const REPAIR_LIMIT_MS = 3000;

/**
 * Everything a page can repair before it reloads to load the app again;
 * returns how many broken app files it replaced. Never rejects, and gives up
 * after `limitMs` (reporting 0) so the reload always goes ahead.
 */
export async function repairBeforeReload(
  repair: () => Promise<number> = repairAll,
  limitMs: number = REPAIR_LIMIT_MS
): Promise<number> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<number>((resolve) => {
    timer = setTimeout(() => resolve(0), limitMs);
  });
  const repaired = await ResultAsync.fromPromise(
    Promise.race([repair(), timeUp]),
    () => ({ kind: 'repair-failed' as const })
  );
  clearTimeout(timer);
  return repaired.unwrapOr(0);
}

async function repairAll(): Promise<number> {
  const [repaired] = await Promise.all([
    repairBrokenAppFiles(),
    retireLegacyServiceWorker(),
  ]);
  return repaired;
}
