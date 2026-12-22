import type { ReloadReason } from '@app/observability/generated/native-diagnostics';
import { reloadApp } from '@app/observability/reload';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { invoke } from '@tauri-apps/api/core';
import { Result, ResultAsync } from 'neverthrow';
import { type Accessor, createEffect, createSignal, onCleanup } from 'solid-js';
import { deviceLooksOffline } from './connectivity';
import { fireAndForget } from './fireAndForget';
import { isEditableInput } from './isEditableInput';
import { keepsBrokenFiles } from './keepsBrokenFiles';
import { getNativeMobilePlatform } from './platform';
import { newerBuildServed, repairBeforeReload } from './servedBuild';

/** What the reload decision needs from the page; replaced in tests. */
export interface ReloadPage {
  isHidden(): boolean;
  isOffline(): boolean;
  /** Whether focus is in a text field that holds text a reload would lose. */
  isEditingText(): boolean;
  /** Loads the page again; `fresh` asks the edge to drop what the browser
   * keeps for this site first (see FRESH_PARAM). */
  reload(reason: ReloadReason, fresh?: boolean): void;
  /** Runs `callback` each time the page is hidden or comes back online. */
  onHiddenOrOnline(callback: () => void): void;
  /** Offers the user a reload now; `build` is the newer build, when known. */
  promptReload(reload: () => void, build?: string): void;
  /** The build the server serves when it is not this page's, else undefined
   * (also when the server can't be reached). */
  newerBuild(): Promise<string | undefined>;
  /** Replaces app files the browser keeps broken; returns how many. */
  repairFiles(): Promise<number>;
  /** Whether a plain reload can't replace a file cut off mid-download
   * (WebKit); then only a fresh load helps. */
  keepsBrokenFiles(): boolean;
}

/** A newer web build this tab can reload into. */
export type PendingWebUpdate = {
  build?: string;
  reload: () => void;
  /** How many of this build's lazy chunks failed to load since it was found. */
  failedLoads?: number;
};

const [pendingWebUpdate, setPendingWebUpdate] =
  createSignal<PendingWebUpdate>();

/** The newer web build waiting for a reload, which the rail's update button offers. */
export { pendingWebUpdate };

const [updateNotice, setUpdateNotice] = createSignal<PendingWebUpdate>();

/** The one-line update notice touch layouts show, until it is dismissed. */
export { updateNotice };

/** Hides the update notice; it stays hidden for that build in this tab. */
export function dismissUpdateNotice(): void {
  setUpdateNotice(undefined);
}

/** Whether focus is in a text field that holds text a reload would lose. */
export function isEditingText(): boolean {
  const focused = document.activeElement;
  if (!isEditableInput(focused)) return false;
  const text =
    focused instanceof HTMLInputElement ||
    focused instanceof HTMLTextAreaElement
      ? focused.value
      : focused?.textContent;
  return Boolean(text?.trim());
}

const browserPage: ReloadPage = {
  isHidden: () => document.visibilityState === 'hidden',
  isOffline: deviceLooksOffline,
  isEditingText,
  reload: (reason, fresh) => reloadApp(reason, Date.now(), { fresh }),
  onHiddenOrOnline(callback) {
    // Run a task later: a page being unloaded also turns hidden, and its
    // timers never run, so leaving the app never becomes a reload.
    const later = () => setTimeout(callback, 0);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') later();
    });
    window.addEventListener('online', later);
  },
  promptReload(reload, build) {
    setPendingWebUpdate({ build, reload });
    // Touch layouts have no rail to show the update button in. The notice
    // shows once per newer build in a tab: dismissed, or reloaded into that
    // build, it stays away.
    if (!isTouchDevice() || !offerOnce(build ?? 'unknown')) return;
    setUpdateNotice({ build, reload });
  },
  newerBuild: () => newerBuildServed(),
  repairFiles: repairBeforeReload,
  keepsBrokenFiles: () => keepsBrokenFiles(),
};

const [reloadingAfterFailedLoad, setReloadingAfterFailedLoad] =
  createSignal(false);

/** True once this page started a reload to recover from a failed file; the
 * crash screen then says the app is loading again instead of failing. */
export { reloadingAfterFailedLoad };

const UPDATE_OFFERED_KEY = 'quewd:update-offered';

/** Builds offered in this page when session storage can't be used. */
const offeredInMemory = new Set<string>();

/** True the first time a tab offers `build`; false after. Without session
 * storage it remembers for this page only: an offer is never a loop. */
function offerOnce(build: string): boolean {
  const offered = sessionList(UPDATE_OFFERED_KEY);
  if (!offered) {
    if (offeredInMemory.has(build)) return false;
    offeredInMemory.add(build);
    return true;
  }
  if (offered.includes(build)) return false;
  saveSessionList(UPDATE_OFFERED_KEY, [...offered, build]);
  return true;
}

/**
 * A list kept in session storage; undefined only when storage can't be used.
 * A value that isn't a list (damaged, or written by another version) reads
 * as empty, so the next save replaces it instead of turning recovery off.
 */
function sessionList(key: string): string[] | undefined {
  const raw = Result.fromThrowable(
    () => sessionStorage.getItem(key),
    () => ({ kind: 'storage-unavailable' as const })
  )();
  if (raw.isErr()) return;
  const parsed = Result.fromThrowable(
    () => JSON.parse(raw.value ?? '[]') as unknown,
    () => ({ kind: 'damaged' as const })
  )();
  if (parsed.isErr() || !Array.isArray(parsed.value)) return [];
  return parsed.value.filter((v): v is string => typeof v === 'string');
}

function saveSessionList(key: string, list: string[]): boolean {
  return Result.fromThrowable(
    () => sessionStorage.setItem(key, JSON.stringify(list)),
    () => ({ kind: 'storage-unavailable' as const })
  )().isOk();
}

const holds = new Set<symbol>();
const releaseListeners = new Set<() => void>();
/** Newer builds this page already offered or scheduled a reload for. */
const scheduled = new Set<string>();
let nativeHoldSyncing = false;

/**
 * Whether work a reload would cut off or lose holds reloads (a call, a
 * recording, an upload or import, unsaved edits), without running unload
 * side effects.
 */
export function hasAutomaticReloadHolds(): boolean {
  return holds.size > 0;
}

/**
 * The mobile updater applies a finished bundle when the app returns to the
 * foreground, without asking this page, so a hold has to reach it too. A new
 * document calls this on mount, because one that died holding never released.
 */
export async function syncNativeReloadHold(): Promise<void> {
  if (nativeHoldSyncing || !getNativeMobilePlatform()) return;
  nativeHoldSyncing = true;
  try {
    // Native commands run as separate tasks, so overlapping writes could land
    // out of order. Send one at a time and finish on the latest state.
    let sent: boolean;
    do {
      sent = holds.size > 0;
      await invoke('set_bundle_reload_hold', { held: sent });
    } while (sent !== holds.size > 0);
  } finally {
    nativeHoldSyncing = false;
  }
}

/**
 * Keeps this tab from reloading by itself into a newer build while work a
 * reload would cut off is running, such as a call, an upload, or a native
 * sign-in sheet. Returns the release. The user can still reload from the
 * prompt.
 */
export function holdAutomaticReload(): () => void {
  const hold = Symbol('automatic reload hold');
  holds.add(hold);
  fireAndForget(syncNativeReloadHold(), 'bundle-update');
  return () => {
    if (!holds.delete(hold)) return;
    fireAndForget(syncNativeReloadHold(), 'bundle-update');
    if (holds.size > 0) return;
    // Later, outside whatever effect or cleanup released the hold, so the
    // listener's work neither joins its tracking nor runs under its owner.
    for (const listener of [...releaseListeners]) queueMicrotask(listener);
  };
}

/**
 * Holds automatic reloads while `active` is true, for as long as the calling
 * owner lives: for unsaved work a reload would lose, such as a draft only this
 * page has.
 */
export function createAutomaticReloadHold(active: Accessor<boolean>) {
  let release: (() => void) | undefined;
  const stop = () => {
    release?.();
    release = undefined;
  };
  createEffect(() => {
    if (!active()) return stop();
    release ??= holdAutomaticReload();
  });
  onCleanup(stop);
}

/**
 * Runs `listener` each time the last automatic reload hold is released.
 * Returns the unsubscribe.
 */
export function onAutomaticReloadHoldsReleased(listener: () => void) {
  releaseListeners.add(listener);
  return () => {
    releaseListeners.delete(listener);
  };
}

/**
 * A newer build of the app took over this tab's local cache, so the tab keeps
 * working without it and should move to that build. It offers a reload, and
 * reloads by itself only while it is in the background and the reload loses
 * nothing: the device is online, nothing holds the tab, and no text is being
 * written. Otherwise it tries again the next time it is hidden or comes back
 * online.
 */
export function reloadForNewerBuild(
  page: ReloadPage = browserPage,
  build?: string
): void {
  const key = build ?? 'unknown';
  if (scheduled.has(key)) return;
  scheduled.add(key);
  const reloadIfIdle = () => {
    if (
      page.isHidden() &&
      !page.isOffline() &&
      holds.size === 0 &&
      !page.isEditingText()
    ) {
      page.reload('cache_replaced_automatic');
    }
  };
  page.onHiddenOrOnline(reloadIfIdle);
  page.promptReload(() => page.reload('update_accepted'), build);
  reloadIfIdle();
}

/**
 * A lazy chunk of this build failed to load and the server serves `build`, a
 * newer one that replaced it. Offers the reload the same way as a newer build.
 */
export function promptReloadForFailedLoad(
  page: ReloadPage = browserPage,
  build?: string
): void {
  reloadForNewerBuild(page, build);
  const current = pendingWebUpdate();
  setPendingWebUpdate({
    reload: () => page.reload('update_accepted'),
    build: build ?? current?.build,
    failedLoads: (current?.failedLoads ?? 0) + 1,
  });
}

/** Allows one automatic reload per build; replaced in tests. */
export interface ReloadOnce {
  /** Records a reload of `build`; false when it already reloaded this session
   * or the reload cannot be recorded, so a reload can never loop. */
  claim(build: string): boolean;
}

const FAILED_LOAD_RELOAD_KEY = 'macro:failed-load-reload';

/** Records every build this tab session reloaded for, so two stale builds
 * served in turn cannot reload each other in a loop. */
const sessionReloadOnce: ReloadOnce = {
  claim(build) {
    const builds = sessionList(FAILED_LOAD_RELOAD_KEY);
    if (!builds || builds.includes(build)) return false;
    return saveSessionList(FAILED_LOAD_RELOAD_KEY, [...builds, build]);
  },
};

/** Whether this tab already reloaded once because a file of `build` failed. */
export function reloadedForFailedLoad(build: string = currentBuild): boolean {
  return sessionList(FAILED_LOAD_RELOAD_KEY)?.includes(build) ?? false;
}

const FRESH_LOADED_KEY = 'quewd:fresh-loaded';

/** Records that this page is a fresh load of `build` (it came with the
 * marker); called as the app starts. */
export function noteFreshLoad(build: string = currentBuild): void {
  const loaded = sessionList(FRESH_LOADED_KEY);
  if (loaded && !loaded.includes(build)) {
    saveSessionList(FRESH_LOADED_KEY, [...loaded, build]);
  }
}

/** Whether this tab already loaded `build` fresh, so another failure is the
 * connection, not anything the browser kept. */
export function freshLoadedThisBuild(build: string = currentBuild): boolean {
  return sessionList(FRESH_LOADED_KEY)?.includes(build) ?? false;
}

const currentBuild = `${import.meta.env.__APP_VERSION__ ?? 'dev'}@${
  import.meta.env.__APP_BUILD_TIME__ ?? 0
}`;

/**
 * A lazy chunk or its CSS failed to load: a deploy removed this build's files,
 * the network dropped it, or the browser kept a broken copy. Once per build per
 * tab session, when the reload loses nothing (online, nothing holds the tab, no
 * text being written), it replaces broken kept files and reloads.
 *
 * Otherwise it offers the reload only when the server really serves a newer
 * build. A failure on the build that is already current is never shown as a
 * new version: reloading into the same build cannot fix it, and offering it
 * again after every reload is how a tab got stuck. It repairs kept files so
 * the next reload, by hand or from the error screen, loads them fresh.
 */
export async function recoverFromFailedLoad(
  page: ReloadPage = browserPage,
  reloadOnce: ReloadOnce = sessionReloadOnce,
  build: string = currentBuild
): Promise<void> {
  const canReload = () =>
    !page.isOffline() && holds.size === 0 && !page.isEditingText();
  if (canReload() && reloadOnce.claim(build)) {
    // WebKit: a plain reload would land on the same kept broken file, so the
    // one automatic recovery is the fresh load, and the person never stays
    // on the crash screen. Elsewhere a plain reload first, fresh if needed.
    const fresh = page.keepsBrokenFiles();
    if (fresh) reloadOnce.claim(`${build}#fresh`);
    await repairSafely(page);
    setReloadingAfterFailedLoad(true);
    page.reload('failed_load_recovery', fresh);
    return;
  }
  const newer = await page.newerBuild();
  if (
    newer === undefined &&
    canReload() &&
    reloadOnce.claim(`${build}#fresh`)
  ) {
    // The reload for this build already ran and a file failed again. WebKit
    // keeps files cut off on a weak signal in the tab's memory, where reloads
    // never replace them; a fresh load clears them. Once per build.
    await repairSafely(page);
    setReloadingAfterFailedLoad(true);
    page.reload('failed_load_recovery', true);
    return;
  }
  if (newer === undefined) {
    // Reloading this same build only helps once a broken file is replaced;
    // each such reload fixes at least one file, and a few per build is the cap.
    const repaired = await repairSafely(page);
    // Not on WebKit, where a plain reload never replaces the kept file.
    if (
      repaired > 0 &&
      !page.keepsBrokenFiles() &&
      canReload() &&
      claimRepairReload(reloadOnce, build)
    ) {
      setReloadingAfterFailedLoad(true);
      page.reload('failed_load_recovery');
    }
    return;
  }
  promptReloadForFailedLoad(reloadingOnce(page, reloadOnce, build), newer);
}

/** The page's repair, as a count that is 0 when the repair failed. */
async function repairSafely(page: ReloadPage): Promise<number> {
  const repaired = await ResultAsync.fromPromise(page.repairFiles(), () => ({
    kind: 'repair-failed' as const,
  }));
  return repaired.unwrapOr(0);
}

const REPAIR_RELOADS = 3;

/** Claims one of the few reloads per build allowed after a real repair. */
function claimRepairReload(reloadOnce: ReloadOnce, build: string): boolean {
  for (let n = 1; n <= REPAIR_RELOADS; n++) {
    if (reloadOnce.claim(`${build}#repaired-${n}`)) return true;
  }
  return false;
}

/**
 * `page`, which reloads by itself into a newer build once per `build`. Its
 * own key: a failed-load reload on a weak signal must not use up the move to
 * a newer build.
 */
const reloadingOnce = (
  page: ReloadPage,
  reloadOnce: ReloadOnce,
  build: string
): ReloadPage => ({
  ...page,
  reload(reason) {
    if (
      reason !== 'cache_replaced_automatic' ||
      reloadOnce.claim(`${build}#to-newer`)
    ) {
      page.reload(reason);
    }
  },
});

/**
 * A newer build of the app has the local cache, so the tab should move to that
 * build, but only when the server serves it: a newer build kept alive in
 * another tab or worker while the server serves this one would otherwise
 * offer a reload that lands right back here, every time. This tab already
 * works on the network without the cache, so then it offers nothing. It reloads
 * by itself at most once per build per tab session.
 */
export async function reloadForSupersededCache(
  page: ReloadPage = browserPage,
  reloadOnce: ReloadOnce = sessionReloadOnce,
  build: string = currentBuild
): Promise<void> {
  const newer = await page.newerBuild();
  if (newer === undefined) return;
  reloadForNewerBuild(reloadingOnce(page, reloadOnce, build), newer);
}

/** Test seam: forget the scheduled reload and every hold. */
export function resetReloadForNewerBuildForTests(): void {
  scheduled.clear();
  offeredInMemory.clear();
  setReloadingAfterFailedLoad(false);
  setUpdateNotice(undefined);
  setPendingWebUpdate(undefined);
  nativeHoldSyncing = false;
  holds.clear();
}
