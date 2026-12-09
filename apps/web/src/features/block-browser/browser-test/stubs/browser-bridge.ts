import { okAsync, type ResultAsync } from 'neverthrow';
import type {
  BrowserAction,
  BrowserBounds,
  BrowserBridgeError,
  BrowserPageReport,
} from '../../queries/browser-bridge';

export type {
  BrowserAction,
  BrowserBounds,
  BrowserBridgeError,
  BrowserPageReport,
  BrowserPageState,
} from '../../queries/browser-bridge';

type Call = { command: string; id: string; url?: string };

declare global {
  interface Window {
    browserCalls: Call[];
  }
}
window.browserCalls = [];

const listeners = new Set<(state: BrowserPageReport) => void>();
const record = (call: Call): ResultAsync<void, BrowserBridgeError> => {
  window.browserCalls.push(call);
  return okAsync(undefined);
};

/** A page "loads" at once: its title is its host. */
const report = (id: string, url: string) => {
  const title = new URL(url).host;
  for (const listener of listeners)
    listener({
      id,
      url,
      title,
      loading: false,
      canGoBack: true,
      canGoForward: false,
    });
};

export const browserAvailable = () => Promise.resolve(true);

export function openBrowser(id: string, url: string, _bounds: BrowserBounds) {
  queueMicrotask(() => report(id, url));
  return record({ command: 'open', id, url });
}

export function placeBrowser(id: string, bounds: BrowserBounds | undefined) {
  return record({ command: bounds ? 'place' : 'hide', id });
}

export function navigateBrowser(id: string, url: string) {
  queueMicrotask(() => report(id, url));
  return record({ command: 'navigate', id, url });
}

export function actOnBrowser(id: string, action: BrowserAction) {
  return record({ command: action, id });
}

export function closeBrowser(id: string) {
  return record({ command: 'close', id });
}

export function captureBrowser(
  id: string
): ResultAsync<string, BrowserBridgeError> {
  window.browserCalls.push({ command: 'capture', id });
  return okAsync('');
}

export function watchBrowser(
  id: string,
  onState: (state: BrowserPageReport) => void
) {
  const listener = (state: BrowserPageReport) => {
    if (state.id === id) onState(state);
  };
  listeners.add(listener);
  return okAsync(() => listeners.delete(listener));
}
