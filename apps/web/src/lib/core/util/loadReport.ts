import { ResultAsync } from 'neverthrow';

/**
 * What the crash screen's "Copy details" adds when screens fail to load: the
 * build, the device, the last failed load, the file it named with what the
 * browser keeps and what the server answers now, and the app files the page
 * loaded last. Safari names no file in a failed import, so the recent files
 * and their sizes are how such a report shows which one came back as a page.
 */

const APP_FILE = /\/app\/[^?#]*\.(?:m?js|css|wasm)$/;
const FILE_IN_MESSAGE = /https?:\/\/[^\s'"]+\/app\/[^\s'"]+\.(?:m?js|css)/;
const PROBE_LIMIT_MS = 2000;

let lastFailedLoad: { at: string; message: string } | undefined;

/** Remembers a failed lazy load for the report. */
export function noteFailedLoad(error: unknown): void {
  lastFailedLoad = {
    at: new Date().toISOString(),
    message:
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error),
  };
}

export const BUILD_ID = `${import.meta.env.__APP_VERSION__ ?? 'dev'}@${
  import.meta.env.__APP_BUILD_TIME__ ?? 0
}`;

/** The device lines: build, browser (its user agent carries the iOS version),
 * home-screen app or tab, and the network the browser reports. */
export function deviceLines(): string[] {
  const nav = navigator as Navigator & {
    standalone?: boolean;
    connection?: { effectiveType?: string };
  };
  const homeScreen =
    nav.standalone === true ||
    (typeof matchMedia === 'function' &&
      matchMedia('(display-mode: standalone)').matches);
  return [
    `Build: ${BUILD_ID}`,
    `Browser: ${nav.userAgent}`,
    `Opened as: ${homeScreen ? 'home-screen app' : 'browser tab'}`,
    `Online: ${nav.onLine}${nav.connection?.effectiveType ? ` (${nav.connection.effectiveType})` : ''}`,
  ];
}

/** The app files the page loaded last, newest last, with their sizes. */
export function recentAppFiles(limit = 8): string[] {
  if (typeof performance === 'undefined') return [];
  return performance
    .getEntriesByType('resource')
    .filter((entry) =>
      APP_FILE.test(new URL(entry.name, location.href).pathname)
    )
    .slice(-limit)
    .map((entry) => {
      const timing = entry as PerformanceResourceTiming & {
        responseStatus?: number;
      };
      const status = timing.responseStatus
        ? ` status ${timing.responseStatus}`
        : '';
      return `  ${new URL(entry.name).pathname} ${timing.decodedBodySize} B in ${Math.round(timing.duration)} ms${status}`;
    });
}

async function describe(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_LIMIT_MS);
  const answer = await ResultAsync.fromPromise(
    fetchImpl(url, { ...init, mode: 'same-origin', signal: controller.signal }),
    (error) => ({ kind: 'failed' as const, error })
  );
  clearTimeout(timer);
  if (answer.isErr()) return `no answer (${String(answer.error.error)})`;
  return `${answer.value.status} ${answer.value.headers.get('content-type') ?? 'no content type'}`;
}

/** The whole report; never rejects, and each network probe stops after 2 s. */
export async function loadReport(
  error: unknown,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const lines = deviceLines();
  const message =
    error instanceof Error
      ? `${error.message}\n${error.stack ?? ''}`
      : String(error);
  if (lastFailedLoad) {
    lines.push(
      `Last failed load: ${lastFailedLoad.at} ${lastFailedLoad.message}`
    );
  }
  const file =
    message.match(FILE_IN_MESSAGE)?.[0] ??
    lastFailedLoad?.message.match(FILE_IN_MESSAGE)?.[0];
  if (file) {
    const [kept, server] = await Promise.all([
      describe(file, { cache: 'only-if-cached' }, fetchImpl),
      describe(file, { cache: 'no-store' }, fetchImpl),
    ]);
    lines.push(
      `Failed file: ${file}`,
      `  kept copy: ${kept}`,
      `  server now: ${server}`
    );
  }
  const recent = recentAppFiles();
  if (recent.length) lines.push('Recent app files:', ...recent);
  return lines.join('\n');
}
