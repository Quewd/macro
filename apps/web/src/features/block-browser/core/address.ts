import { match } from 'ts-pattern';

/**
 * What the new-tab launcher and the browser's address bar do with typed text:
 * open a web address, or search for it.
 *
 * Only `http:` and `https:` pages load in the browser tab. Anything else
 * (`javascript:`, `file:`, `tauri:`, app schemes) is never treated as an
 * address, so typed text can never reach the app's own webview or files.
 */
export type AddressInput =
  | { kind: 'url'; url: string }
  | { kind: 'search'; query: string }
  | { kind: 'empty' };

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
// A host with at least one dot and a 2+ letter label at the end, or localhost,
// or an IPv4 address; an optional port, path, query or fragment after it.
const BARE_HOST =
  /^(localhost|(\d{1,3}\.){3}\d{1,3}|([a-z0-9-]+\.)+[a-z]{2,63})(:\d{1,5})?([/?#].*)?$/i;

/** Reads typed text as a web address, a search, or nothing. */
export function parseAddressInput(raw: string): AddressInput {
  const text = raw.trim();
  if (!text) return { kind: 'empty' };

  if (SCHEME.test(text) && !/^localhost:\d/i.test(text)) {
    const url = safeWebUrl(text);
    return url ? { kind: 'url', url } : { kind: 'search', query: text };
  }

  if (!/\s/.test(text) && BARE_HOST.test(text)) {
    const scheme = /^(localhost|(\d{1,3}\.){3}\d{1,3})(:|\/|$)/i.test(text)
      ? 'http'
      : 'https';
    const url = safeWebUrl(`${scheme}://${text}`);
    if (url) return { kind: 'url', url };
  }

  return { kind: 'search', query: text };
}

/** The URL if it is an `http:` or `https:` address, normalized; else undefined. */
export function safeWebUrl(text: string): string | undefined {
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (!url.hostname) return;
    return url.href;
  } catch {
    return;
  }
}

/** A web search for text the browser should open as a page. */
export function webSearchUrl(query: string): string {
  return `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
}

/** Where the browser tab goes for typed address-bar text. */
export function addressBarDestination(raw: string): string | undefined {
  return match(parseAddressInput(raw))
    .with({ kind: 'url' }, (input) => input.url)
    .with({ kind: 'search' }, (input) => webSearchUrl(input.query))
    .with({ kind: 'empty' }, () => undefined)
    .exhaustive();
}
