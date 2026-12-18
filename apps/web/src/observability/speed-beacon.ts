/**
 * Load-speed beacon: how long the app took to show something on a real
 * person's device, so slow loads can be read from the server and not guessed.
 *
 * One small GET to `<base>/t` per page load (and one when the page is left),
 * carrying only numbers and short fixed words: timings, request counts, the
 * long-task total, browser family, window size, and the first path segment of
 * each screen. It never carries an id, a name, a path below the first
 * segment, a query string, an address, content, or anything that links two
 * visits together (the load id is random per page load and never stored).
 */
import { getPlatform, isTauri } from '@core/util/platform';
import { getWebOrigin } from '@core/util/webOrigin';
import { perfMark } from './perf-marks';

type Shell = 'app' | 'auth' | 'public';
type Screen = { name: string; ms: number; timedOut: boolean };

/** Where the beacon goes: our own origin (the web origin from the native apps too). */
export const BEACON_PATH = '/app/t';
/** The load summary leaves this long after navigation start. */
const SUMMARY_AT_MS = 20_000;
/** A screen that still shows a placeholder after this long is reported as timed out. */
const SCREEN_GIVE_UP_MS = 20_000;
/** Long tasks only count this far into the load. */
const LOAD_WINDOW_MS = 10_000;
/** A placeholder anywhere on the page means a screen is still loading. */
const LOADING_SELECTOR = '.skeleton-shimmer, [aria-busy="true"]';
/** The only screen names that may leave the app: our own first path words. */
const SCREEN_NAMES = new Set([
  'home',
  'explore',
  'quips',
  'drive',
  'channels',
  'mail',
  'tasks',
  'agents',
  'calendar',
  'notifications',
  'calls',
  'folders',
  'companies',
  'settings',
  'activity',
  'reviews',
  'booking-links',
  'orders',
  'teleprompter',
  'projects',
  'search',
  'assets',
  'login',
  'welcome',
  'services',
  'pricing',
  'studio',
]);
/** The only API services whose name may leave the app. */
const API_SERVICES = new Set([
  'auth',
  'agent-harness',
  'ai-editing',
  'calendar',
  'contacts',
  'cognition',
  'dss',
  'email',
  'image-proxy',
  'lexical',
  'notification',
  'scheduled-action',
  'sync',
  'unfurl',
  'local-storage',
  'static-file',
  'connection-gateway',
  'preview',
]);
const SLOW_API_COUNT = 3;

type State = {
  loadId: string;
  shell: Shell | 'none';
  drawnAt: number | null;
  firstContentAt: number | null;
  longTasks: { start: number; ms: number }[];
  fcp: number | null;
  lcp: number | null;
  inputDelay: number | null;
  screens: Screen[];
  sentScreens: number;
  summarySent: boolean;
};

let state: State | undefined;
let sendFromLocalhost = false;
let summaryTimer: ReturnType<typeof setTimeout> | undefined;

let settleFirstScreen: () => void = () => {};
const firstScreenSettled = new Promise<void>((resolve) => {
  settleFirstScreen = resolve;
});
/** Longest background work waits for the first screen before it starts anyway. */
const SETTLE_WAIT_MAX_MS = 15_000;

/**
 * Resolves once the first screen shows no placeholder, or after a cap, or at
 * once when the beacon never started. Background work (warming other screens)
 * starts here so it never competes with the first screen.
 */
export function whenFirstScreenSettled(): Promise<void> {
  if (!state) return Promise.resolve();
  let cap: ReturnType<typeof setTimeout> | undefined;
  const capped = new Promise<void>((resolve) => {
    cap = setTimeout(resolve, SETTLE_WAIT_MAX_MS);
  });
  return Promise.race([firstScreenSettled, capped]).finally(() =>
    clearTimeout(cap)
  );
}

/** A random id for this page load only. Not stored, not sent again. */
function randomId(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A path as a fixed word: the first segment if it is one of our screens, else `other`. */
export function screenName(pathname: string, base = '/app'): string {
  const rest = pathname.startsWith(base)
    ? pathname.slice(base.length)
    : pathname;
  const first = rest.split('/').filter(Boolean)[0];
  if (!first) return 'home';
  return SCREEN_NAMES.has(first) ? first : 'other';
}

/** An API address as its service name only; anything else becomes `x`. */
export function apiShape(url: string): string {
  let path: string;
  try {
    path = new URL(url, 'https://x.invalid').pathname;
  } catch {
    return 'x';
  }
  const service = path.split('/').filter(Boolean)[0];
  return service && API_SERVICES.has(service) ? service : 'x';
}

/** Browser family and major version, window bucket, and nothing else of the agent string. */
export function browserLabel(agent: string): string {
  const pick = (pattern: RegExp, name: string) => {
    const match = pattern.exec(agent);
    return match ? `${name}${match[1]}` : null;
  };
  const family =
    pick(/Edg\/(\d+)/, 'edge') ??
    pick(/Firefox\/(\d+)/, 'firefox') ??
    pick(/(?:Chrome|CriOS)\/(\d+)/, 'chrome') ??
    pick(/Version\/(\d+)[\d.]* .*Safari/, 'safari') ??
    'other';
  const os = /iPhone|iPad/.test(agent)
    ? 'ios'
    : /Android/.test(agent)
      ? 'android'
      : /Mac OS X/.test(agent)
        ? 'mac'
        : /Windows/.test(agent)
          ? 'win'
          : /Linux/.test(agent)
            ? 'linux'
            : 'os';
  return `${family}-${os}`;
}

/** Whether to send at all: never from a developer's own machine. */
function shouldSend(): boolean {
  if (sendFromLocalhost || isTauri()) return true;
  const host = location.hostname;
  return !(
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.local') ||
    host === '[::1]'
  );
}

function ms(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(Math.round(value));
}

function longTaskTotal(until: number): { total: number; count: number } {
  const tasks = state?.longTasks.filter((t) => t.start < until) ?? [];
  return {
    total: tasks.reduce((sum, t) => sum + t.ms, 0),
    count: tasks.length,
  };
}

/** Calm: when the last long task of the load window ended, or when the shell drew. */
function calmAt(): number | null {
  if (!state || state.drawnAt === null) return null;
  const drawn = state.drawnAt;
  return state.longTasks
    .filter((t) => t.start < LOAD_WINDOW_MS && t.start + t.ms >= drawn)
    .reduce((end, t) => Math.max(end, t.start + t.ms), drawn);
}

/** The request side of the picture, read from the browser's own list. */
function requestFacts(): Record<string, string> {
  const entries = performance.getEntriesByType(
    'resource'
  ) as PerformanceResourceTiming[];
  const api = entries.filter(
    (e) => e.initiatorType === 'fetch' || e.initiatorType === 'xmlhttprequest'
  );
  const slowest = [...api]
    .sort((a, b) => b.duration - a.duration)
    .slice(0, SLOW_API_COUNT)
    .map((e) => `${apiShape(e.name)}:${Math.round(e.duration)}`);
  return {
    req: String(entries.length),
    api: String(api.length),
    kb: String(
      Math.round(entries.reduce((sum, e) => sum + e.transferSize, 0) / 1024)
    ),
    slow: slowest.join('~'),
  };
}

function screensParam(from: number): string {
  return (state?.screens ?? [])
    .slice(from)
    .map((s) => `${s.name}:${s.ms}${s.timedOut ? 't' : ''}`)
    .join('~');
}

function send(params: Record<string, string>): void {
  if (!state || !shouldSend()) return;
  const query = new URLSearchParams({ v: '1', id: state.loadId, ...params });
  try {
    void fetch(`${getWebOrigin()}${BEACON_PATH}?${query}`, {
      method: 'GET',
      keepalive: true,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    }).catch(() => {});
  } catch {
    // A beacon that cannot leave is dropped.
  }
}

function sendSummary(kind: 'load' | 'end'): void {
  if (!state) return;
  const s = state;
  if (kind === 'load' && s.summarySent) return;
  if (kind === 'end' && s.screens.length === s.sentScreens) return;
  clearTimeout(summaryTimer);
  const params: Record<string, string> = { k: kind };
  if (!s.summarySent) {
    s.summarySent = true;
    const nav = performance.getEntriesByType('navigation')[0] as
      | PerformanceNavigationTiming
      | undefined;
    const lt = longTaskTotal(LOAD_WINDOW_MS);
    Object.assign(params, {
      b: browserLabel(navigator.userAgent),
      pf: getPlatform(),
      sh: s.shell,
      w: String(Math.round(window.innerWidth / 100) * 100),
      h: String(Math.round(window.innerHeight / 100) * 100),
      dpr: String(Math.round(devicePixelRatio)),
      build: String(import.meta.env.__APP_VERSION__ ?? '').slice(0, 24),
      nt: nav?.type ?? '',
      ttfb: ms(nav?.responseStart),
      fcp: ms(s.fcp),
      lcp: ms(s.lcp),
      drawn: ms(s.drawnAt),
      first: ms(s.firstContentAt),
      calm: ms(calmAt()),
      fid: ms(s.inputDelay),
      lt: String(Math.round(lt.total)),
      ltn: String(lt.count),
      ...requestFacts(),
    });
  }
  params.scr = screensParam(s.sentScreens);
  s.sentScreens = s.screens.length;
  send(params);
}

/** Starts a screen clock; the screen is done when no placeholder is on the page. */
function watchScreen(name: string, startedAt: number, isFirst: boolean): void {
  let quiet = 0;
  let finished = false;
  const finish = (timedOut: boolean) => {
    if (finished || !state) return;
    finished = true;
    clearInterval(timer);
    const at = performance.now();
    const elapsed = Math.round(at - startedAt);
    state.screens.push({ name, ms: elapsed, timedOut });
    if (isFirst && state.firstContentAt === null && !timedOut)
      state.firstContentAt = at;
    if (isFirst) {
      perfMark('speed.first-screen-settled', { timedOut });
      settleFirstScreen();
    }
  };
  const timer = setInterval(() => {
    const now = performance.now();
    if (now - startedAt > SCREEN_GIVE_UP_MS) return finish(true);
    const root = document.getElementById('root');
    const bootShell = document.getElementById('boot-shell');
    const loading =
      !root?.firstElementChild ||
      !!bootShell ||
      !!root.querySelector(LOADING_SELECTOR);
    // Two quiet checks in a row so a placeholder swapping to content is not
    // taken for done in between.
    quiet = loading ? 0 : quiet + 1;
    if (quiet >= 2) finish(false);
  }, 100);
}

function watchNavigation(): void {
  let current = screenName(location.pathname);
  const changed = () => {
    const next = screenName(location.pathname);
    if (next === current) return;
    current = next;
    watchScreen(next, performance.now(), false);
  };
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method].bind(history);
    history[method] = (...args: Parameters<History['pushState']>) => {
      original(...args);
      queueMicrotask(changed);
    };
  }
  window.addEventListener('popstate', changed);
  watchScreen(current, 0, true);
}

function observe(
  type: string,
  onEntries: (entries: PerformanceEntryList, stop: () => void) => void
) {
  try {
    const observer: PerformanceObserver = new PerformanceObserver((list) =>
      onEntries(list.getEntries(), () => observer.disconnect())
    );
    observer.observe({ type, buffered: true });
  } catch {
    // The browser does not report this kind: the number stays empty.
  }
}

/** Starts the clocks. Call once, as early as the entry module allows. */
export function startSpeedBeacon(
  options: { sendFromLocalhost?: boolean } = {}
): void {
  sendFromLocalhost = options.sendFromLocalhost ?? false;
  if (
    state ||
    typeof window === 'undefined' ||
    typeof performance === 'undefined'
  )
    return;
  state = {
    loadId: randomId(),
    shell: 'none',
    drawnAt: null,
    firstContentAt: null,
    longTasks: [],
    fcp: null,
    lcp: null,
    inputDelay: null,
    screens: [],
    sentScreens: 0,
    summarySent: false,
  };
  observe('paint', (entries) => {
    for (const e of entries)
      if (e.name === 'first-contentful-paint' && state) state.fcp = e.startTime;
  });
  observe('largest-contentful-paint', (entries) => {
    const last = entries[entries.length - 1];
    if (last && state) state.lcp = last.startTime;
  });
  // Long tasks only matter for the load: stop watching once it is over.
  observe('longtask', (entries, stop) => {
    for (const e of entries) {
      if (e.startTime > LOAD_WINDOW_MS) return stop();
      state?.longTasks.push({ start: e.startTime, ms: e.duration });
    }
  });
  observe('first-input', (entries) => {
    const e = entries[0] as PerformanceEventTiming | undefined;
    if (e && state) state.inputDelay = e.processingStart - e.startTime;
  });
  // Keep every request of the load in the browser's list, so the counts are whole.
  performance.setResourceTimingBufferSize?.(3000);
  watchNavigation();
  summaryTimer = setTimeout(
    () => sendSummary('load'),
    Math.max(0, SUMMARY_AT_MS - performance.now())
  );
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden')
      sendSummary(state?.summarySent ? 'end' : 'load');
  });
}

/** The first shell to draw: the app chrome is on screen. */
export function markShellDrawn(kind: Shell): void {
  if (!state || state.drawnAt !== null) return;
  state.drawnAt = performance.now();
  state.shell = kind;
}
