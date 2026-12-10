import { isTauri } from '@core/util/platform';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { type Result, ResultAsync } from 'neverthrow';

/**
 * The desktop app's in-app browser: a Chromium view the native shell lays over
 * a browser split. Only the macOS Chromium build has it; everywhere else
 * `browserAvailable` answers false and the split offers the system browser.
 */

export type BrowserBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type BrowserPageState = {
  id: string;
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
};

/** One report from the app: title and loading come only when they change. */
export type BrowserPageReport = Omit<BrowserPageState, 'title' | 'loading'> &
  Partial<Pick<BrowserPageState, 'title' | 'loading'>>;

export type BrowserAction = 'back' | 'forward' | 'reload' | 'stop';

export type BrowserBridgeError =
  | { kind: 'unavailable' }
  | { kind: 'failed'; message: string };

const STATE_EVENT = 'quewd-browser://state';

const toError = (error: unknown): BrowserBridgeError => ({
  kind: 'failed',
  message: error instanceof Error ? error.message : String(error),
});

const call = <T>(
  command: string,
  args: Record<string, unknown>
): ResultAsync<T, BrowserBridgeError> =>
  ResultAsync.fromPromise(invoke<T>(command, args), toError);

let availability: Promise<boolean> | undefined;

/** Whether this app has the in-app browser. Asked once per launch. */
export function browserAvailable(): Promise<boolean> {
  if (!isTauri()) return Promise.resolve(false);
  availability ??= askAvailability();
  return availability;
}

async function askAvailability(): Promise<boolean> {
  const answer = await call<boolean>('quewd_browser_available', {});
  return answer.isOk() && answer.value === true;
}

/** Opens (or reveals) browser `id` over `bounds`, loading `url` if it is new. */
export function openBrowser(
  id: string,
  url: string,
  bounds: BrowserBounds
): ResultAsync<void, BrowserBridgeError> {
  return call('quewd_browser_open', { id, url, ...bounds });
}

/** Moves browser `id`, or hides it when `bounds` is undefined. */
export function placeBrowser(
  id: string,
  bounds: BrowserBounds | undefined
): ResultAsync<void, BrowserBridgeError> {
  return call('quewd_browser_place', {
    id,
    visible: bounds !== undefined,
    ...(bounds ?? { x: 0, y: 0, width: 0, height: 0 }),
  });
}

export function navigateBrowser(
  id: string,
  url: string
): ResultAsync<void, BrowserBridgeError> {
  return call('quewd_browser_navigate', { id, url });
}

export function actOnBrowser(
  id: string,
  action: BrowserAction
): ResultAsync<void, BrowserBridgeError> {
  return call('quewd_browser_action', { id, action });
}

export function closeBrowser(
  id: string
): ResultAsync<void, BrowserBridgeError> {
  return call('quewd_browser_close', { id });
}

/** A PNG of what browser `id` shows now, base64-encoded. */
export function captureBrowser(
  id: string
): ResultAsync<string, BrowserBridgeError> {
  return call('quewd_browser_capture', { id });
}

/** Follows the page shown in browser `id`: its address, title and history. */
export async function watchBrowser(
  id: string,
  onState: (state: BrowserPageReport) => void
): Promise<Result<UnlistenFn, BrowserBridgeError>> {
  return ResultAsync.fromPromise(
    listen<BrowserPageReport>(STATE_EVENT, (event) => {
      if (event.payload.id === id) onState(event.payload);
    }),
    toError
  );
}
