import { isMobileWeb } from '@core/mobile/isMobileWeb';
import { pageUnloading } from '@core/util/pageUnloading';
import { type Accessor, createEffect, on, onCleanup } from 'solid-js';

/**
 * History-state key holding the open sheets that pushed an entry, innermost
 * last. A stack, so a sheet opened over another keeps the outer one's id.
 */
export const HISTORY_SHEET_KEY = 'quewdSheets';

/** Sheets whose history entry is still theirs. */
const LIVE = new Set<string>();
let nextId = 0;
let staleListener = false;
/**
 * The grace the next closing sheet gives a navigation still on its way, set by
 * closeSheetsForNavigation and taken by that one sheet only.
 */
let navigationGraceMs: number | undefined;
/** Long enough for a route that loads before it pushes (a new quewd thread). */
const NAVIGATION_GRACE_MS = 2000;

/**
 * Call right before closing a sheet for a navigation that may push later than
 * the same tap (the router resolves some routes first). That sheet, and only
 * that one, leaves its entry for the push to land over instead of going Back,
 * which would undo the navigation when it arrives; the stale-entry step keeps
 * one Back one page. If nothing has pushed when the grace runs out (the row
 * led to the page already showing), the sheet takes its entry off as usual.
 */
export function closeSheetsForNavigation(
  graceMs: number = NAVIGATION_GRACE_MS
) {
  navigationGraceMs = graceMs;
  // Only a sheet closed by the same tap takes it.
  setTimeout(() => {
    navigationGraceMs = undefined;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The sheet ids the given history entry was pushed for. */
export function historySheetIds(state: unknown): string[] {
  if (!isRecord(state)) return [];
  const ids = state[HISTORY_SHEET_KEY];
  return Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === 'string')
    : [];
}

function withIds(state: unknown, ids: string[]): Record<string, unknown> {
  const base = isRecord(state) ? { ...state } : {};
  if (ids.length > 0) base[HISTORY_SHEET_KEY] = ids;
  else delete base[HISTORY_SHEET_KEY];
  return base;
}

/**
 * Back that lands on an entry left by a sheet that is gone (it closed for a
 * navigation, which pushed over its entry) shows the same page twice. Step
 * over it, so one Back is one page.
 */
function listenForStaleEntries() {
  if (staleListener) return;
  staleListener = true;
  window.addEventListener('popstate', () => {
    // A Back now would cancel the navigation the page is leaving by.
    if (pageUnloading()) return;
    const ids = historySheetIds(window.history.state);
    const top = ids.at(-1);
    if (top !== undefined && !LIVE.has(top)) window.history.back();
  });
}

/**
 * Part of the split router because it writes `window.history` (FE-81: only
 * the router does). The entry it pushes is a copy of the current one, router
 * slice included, so the router reads Back off it as staying put: no pane
 * moves, no leave guard runs. A router push made while the sheet is open
 * lands over the entry; the stale-entry step above then keeps one Back one
 * page.
 *
 * Lets the system Back (Android's Back, the iOS edge swipe, the browser's
 * Back button) close a sheet before it leaves the page, as on ChatGPT's and
 * Claude's phone websites.
 *
 * Opening pushes a history entry for the same URL; Back pops it and the sheet
 * closes. Closing the sheet any other way (scrim, Escape, a row) takes its
 * entry back off, unless a navigation has already pushed over it. Only on the
 * phone website: the apps own their Back, and desktop has none to catch.
 */
export function useHistorySheet(
  open: Accessor<boolean>,
  setOpen: (open: boolean) => void,
  options: { enabled?: () => boolean } = {}
) {
  const enabled = options.enabled ?? isMobileWeb;
  let id: string | undefined;
  let href: string | undefined;

  const onPopState = () => {
    if (id === undefined) return;
    if (historySheetIds(window.history.state).includes(id)) return;
    // Back took the entry: the sheet closes without popping again.
    LIVE.delete(id);
    id = undefined;
    setOpen(false);
  };

  const push = () => {
    listenForStaleEntries();
    id = `sheet-${++nextId}`;
    href = window.location.href;
    LIVE.add(id);
    const state = window.history.state;
    window.history.pushState(
      withIds(state, [...historySheetIds(state), id]),
      ''
    );
    window.addEventListener('popstate', onPopState);
  };

  const release = () => {
    if (id === undefined) return;
    const closing = id;
    const closingHref = href;
    id = undefined;
    LIVE.delete(closing);
    window.removeEventListener('popstate', onPopState);
    const grace = navigationGraceMs ?? 0;
    navigationGraceMs = undefined;
    // Deferred, so a navigation made by the same tap (a menu row) pushes
    // first; going back then would undo it. A row whose page pushes later
    // (closeSheetsForNavigation) waits its grace.
    setTimeout(() => {
      // The page started leaving (sign-out) after this sheet closed: a Back
      // now cancels that navigation and strands the app on the old page.
      if (pageUnloading()) return;
      const ids = historySheetIds(window.history.state);
      if (!ids.includes(closing)) return;
      if (ids.at(-1) === closing && window.location.href === closingHref) {
        window.history.back();
        return;
      }
      // The page replaced its URL while the sheet was open: keep that URL and
      // just drop the mark, rather than going back to the old one.
      window.history.replaceState(
        withIds(
          window.history.state,
          ids.filter((entry) => entry !== closing)
        ),
        ''
      );
    }, grace);
  };

  createEffect(
    on(open, (isOpen) => {
      if (isOpen && id === undefined && enabled()) push();
      else if (!isOpen) release();
    })
  );
  onCleanup(release);
}
