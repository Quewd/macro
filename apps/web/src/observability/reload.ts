import { fireAndForget } from '@core/util/fireAndForget';
import { frontendInstanceId } from './frontend-instance';
import type { ReloadReason } from './generated/native-diagnostics';
import { sendNativeDiagnostic } from './native-diagnostics';

const KEY = 'macro-pending-reload';
const REASONS = [
  'cache_replaced_automatic',
  'update_accepted',
  'failed_load_recovery',
  'user_recovery',
  'logout',
] satisfies ReloadReason[];
/**
 * A one-time marker on the page address for a load that must not reuse what
 * the tab keeps. WebKit can keep script files cut off on a weak signal in the
 * tab's memory; reloads and fetches never replace them, so every reload of the
 * tab fails the same way until it is closed. The edge answers an address with
 * this marker with `Clear-Site-Data: "cache"`, which drops them. The app
 * removes the marker from the address as it starts.
 */
export const FRESH_PARAM = 'quewd-fresh';

/** `href` with the one-time fresh-load marker. */
export function freshPageUrl(
  href: string = window.location.href,
  now: number = Date.now()
): string {
  const url = new URL(href);
  url.searchParams.set(FRESH_PARAM, String(now));
  return url.toString();
}

/** Removes the fresh-load marker from the address bar, keeping the page;
 * true when the page came with it. */
export function stripFreshMarker(): boolean {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(FRESH_PARAM)) return false;
  url.searchParams.delete(FRESH_PARAM);
  window.history.replaceState(window.history.state, '', url.toString());
  return true;
}

/** When the last automatic reload was asked for. */
let automaticAt: number | undefined;
const REPEAT_WINDOW_MS = 3000;
const AUTOMATIC: readonly ReloadReason[] = [
  'cache_replaced_automatic',
  'failed_load_recovery',
];

/**
 * Record intent before unloading; native acknowledgement is capped at 250ms.
 * A person's press always goes through: a reload the browser dropped (a page
 * frozen in the background, or kept in the back-forward cache) must never make
 * Reload do nothing. Automatic reloads asked again within a moment are one.
 */
export function reloadApp(
  reason: ReloadReason,
  now = Date.now(),
  { fresh = false }: { fresh?: boolean } = {}
): void {
  if (AUTOMATIC.includes(reason)) {
    if (automaticAt !== undefined && now - automaticAt < REPEAT_WINDOW_MS) {
      return;
    }
    automaticAt = now;
  }
  const reloadId = crypto.randomUUID();
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        reloadId,
        reason,
        frontendInstanceId,
        timestampMs: Date.now(),
      })
    );
  } catch {
    /* Storage restrictions must not prevent recovery. */
  }
  fireAndForget(reloadAfterRecording(reloadId, reason, fresh), 'app-reload');
}

async function reloadAfterRecording(
  reloadId: string,
  reason: ReloadReason,
  fresh: boolean
) {
  try {
    const recording = sendNativeDiagnostic({
      kind: 'reload_requested',
      reload_id: reloadId,
      reason,
    });
    // The idle decision was just made synchronously. Waiting could let the
    // user foreground the app or start held work before an automatic reload.
    if (reason === 'cache_replaced_automatic') {
      fireAndForget(recording, 'automatic-reload-diagnostic');
    } else {
      await recording;
    }
  } finally {
    if (fresh) window.location.replace(freshPageUrl());
    else window.location.reload();
  }
}

/** Consume once; this is reload intent, never proof the request caused a crash. */
export function consumeReloadIntent(now = Date.now()) {
  try {
    const saved = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!saved) return undefined;
    const value: unknown = JSON.parse(saved);
    if (
      !value ||
      typeof value !== 'object' ||
      !('reason' in value) ||
      !REASONS.some((reason) => reason === value.reason) ||
      !('reloadId' in value) ||
      typeof value.reloadId !== 'string' ||
      value.reloadId.length !== 36 ||
      !('frontendInstanceId' in value) ||
      typeof value.frontendInstanceId !== 'string' ||
      value.frontendInstanceId.length !== 36 ||
      !('timestampMs' in value) ||
      typeof value.timestampMs !== 'number' ||
      !Number.isFinite(value.timestampMs) ||
      now < value.timestampMs ||
      now - value.timestampMs > 30 * 60_000
    )
      return undefined;
    return {
      requested_reload_id: value.reloadId,
      requested_reload_reason: String(value.reason),
      requested_reload_timestamp_ms: value.timestampMs,
      requested_reload_frontend_instance_id: value.frontendInstanceId,
    };
  } catch {
    return undefined;
  }
}
