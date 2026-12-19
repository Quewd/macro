import { isTauri } from './platform';
import { QUEWD_WEB_ORIGIN } from './webOrigin';

const Hosts = {
  Prod: 'quewd.com',
  App: 'app.quewd.com',
  Dev: 'dev.quewd.com',
  // Links made before the move to quewd.com still open inside the app.
  LegacyProd: 'quewd.com',
  LegacyStaging: 'staging.quewd.com',
  Localhost: 'localhost',
  // The webview's own origin under the http asset scheme (e.g. Windows/Android),
  // where `window.location.hostname` is `tauri.localhost` rather than `localhost`.
  TauriLocalhost: 'tauri.localhost',
} as const;

/** Hosts that serve the Quewd web app, the configured web origin included. */
const QUEWD_APP_HOSTS: ReadonlySet<string> = new Set([
  Hosts.Prod,
  Hosts.App,
  Hosts.Dev,
  Hosts.LegacyProd,
  Hosts.LegacyStaging,
  webOriginHostname(),
]);

function webOriginHostname(): string {
  try {
    return cleanHostname(new URL(QUEWD_WEB_ORIGIN).hostname);
  } catch {
    return Hosts.Prod;
  }
}

function cleanHostname(hostname: string): string {
  // Strip only a leading `www.` (parity with the Rust `strip_prefix("www.")`);
  // a bare `replace('www.', '')` would also collapse a mid-string occurrence,
  // e.g. `macro.www.com` -> `quewd.com`, letting a foreign host masquerade as
  // a Quewd one.
  return hostname.toLowerCase().replace(/^www\./, '');
}

/**
 * Whether a hostname serves Quewd: a known Quewd host (current or legacy), the
 * configured web origin's host, or the host this app is running on.
 */
export function isQuewdHost(hostname: string): boolean {
  const target = cleanHostname(hostname);
  return (
    QUEWD_APP_HOSTS.has(target) ||
    target === cleanHostname(window.location.hostname)
  );
}

export function isValidQuewdAppHostname(hostname: string): boolean {
  const current = cleanHostname(window.location.hostname);
  const target = cleanHostname(hostname);
  if (current === target) {
    return true;
  }
  if (
    (target === Hosts.Dev && current === Hosts.Localhost) ||
    (target === Hosts.Localhost && current === Hosts.Dev)
  ) {
    return true;
  }
  // On Tauri, window.location.hostname is 'localhost' (custom tauri:// scheme)
  // or 'tauri.localhost' (http asset scheme, e.g. Windows/Android), but Quewd
  // links are built with the real web origin (quewd.com, or a legacy
  // quewd.com host for links made before the move). The desktop app can also
  // show the live site itself, on quewd.com. Accept any recognized Quewd host
  // when running inside the native Tauri app.
  if (
    isTauri() &&
    (current === Hosts.Localhost ||
      current === Hosts.TauriLocalhost ||
      QUEWD_APP_HOSTS.has(current))
  ) {
    return QUEWD_APP_HOSTS.has(target);
  }
  return false;
}

type InternalAppLink = {
  path: string;
  query: string;
  fragment?: string;
};

/**
 * Parses an absolute URL pointing at the Quewd web app (e.g.
 * `https://quewd.com/app/channel/<id>?message=<id>`) into a router path, query
 * and fragment; a booking receipt link keeps its private token in the fragment.
 * Returns null for anything that is not a Quewd `/app` URL.
 *
 * The `/app` prefix is stripped because the Tauri router uses `/` as its
 * base (mirrors `QuewdScheme::from_url` on the Rust side).
 */
export function parseInternalAppLink(url: string): InternalAppLink | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const pathname = parsed.pathname;
  if (pathname !== '/app' && !pathname.startsWith('/app/')) {
    return null;
  }
  if (!isValidQuewdAppHostname(parsed.hostname)) {
    return null;
  }
  return {
    path: pathname.slice('/app'.length) || '/',
    query: parsed.search.slice(1),
    fragment: parsed.hash.slice(1) || undefined,
  };
}
