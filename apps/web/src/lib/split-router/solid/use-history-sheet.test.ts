import { beginPageUnload } from '@core/util/pageUnloading';
import { createRoot, createSignal } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { createBrowserHistory } from '../history/browser';
import type { ExternalChange } from '../history/types';
import {
  closeSheetsForNavigation,
  historySheetIds,
  useHistorySheet,
} from './use-history-sheet';

const popped = () =>
  new Promise<void>((resolve) =>
    window.addEventListener('popstate', () => resolve(), { once: true })
  );
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

function mountSheet() {
  return createRoot((d) => {
    dispose = d;
    const [open, setOpen] = createSignal(false);
    useHistorySheet(open, setOpen, { enabled: () => true });
    return { open, setOpen };
  });
}

it('Back closes an open sheet and keeps the URL', async () => {
  const sheet = mountSheet();
  const url = window.location.href;
  const length = window.history.length;

  sheet.setOpen(true);
  expect(window.history.length).toBe(length + 1);
  expect(historySheetIds(window.history.state)).toHaveLength(1);

  const pop = popped();
  window.history.back();
  await pop;
  expect(sheet.open()).toBe(false);
  expect(window.location.href).toBe(url);
  expect(historySheetIds(window.history.state)).toHaveLength(0);
});

it('closing the sheet itself takes its history entry back off', async () => {
  const sheet = mountSheet();
  sheet.setOpen(true);
  expect(historySheetIds(window.history.state)).toHaveLength(1);

  const pop = popped();
  sheet.setOpen(false);
  await pop;
  expect(historySheetIds(window.history.state)).toHaveLength(0);
});

it('a navigation made while closing is not undone', async () => {
  const sheet = mountSheet();
  sheet.setOpen(true);
  sheet.setOpen(false);
  window.history.pushState({}, '', '#next');
  await tick();
  await tick();
  expect(window.location.hash).toBe('#next');
});

it('a navigation that pushes after the close is not undone', async () => {
  const sheet = mountSheet();
  sheet.setOpen(true);
  // Browsers run Back as a later task: one called here would land after the
  // route's push below and undo it, so the close must not call it at all.
  const back = vi.spyOn(window.history, 'back');
  closeSheetsForNavigation();
  sheet.setOpen(false);
  // The route resolves first (a new Q thread), then pushes: after the
  // sheet's deferred release has run.
  await new Promise<void>((resolve) =>
    setTimeout(() => {
      window.history.pushState({}, '', '#q-thread');
      resolve();
    }, 0)
  );
  await tick();
  expect(back).not.toHaveBeenCalled();
  expect(window.location.hash).toBe('#q-thread');
  back.mockRestore();
});

it('a row that leads nowhere new still takes the entry off after the grace', async () => {
  const sheet = mountSheet();
  sheet.setOpen(true);
  const url = window.location.href;
  closeSheetsForNavigation(40);
  sheet.setOpen(false);
  await tick();
  // Still waiting for a push that may come.
  expect(historySheetIds(window.history.state)).toHaveLength(1);
  const pop = popped();
  await pop;
  expect(historySheetIds(window.history.state)).toHaveLength(0);
  expect(window.location.href).toBe(url);
});

it('the grace is only for the sheet that closed with the tap', async () => {
  const a = mountSheet();
  a.setOpen(true);
  closeSheetsForNavigation(5000);
  a.setOpen(false);
  window.history.pushState({}, '', '#elsewhere');
  await tick();
  const b = mountSheet();
  b.setOpen(true);
  expect(historySheetIds(window.history.state)).toHaveLength(1);
  const pop = popped();
  b.setOpen(false);
  await pop;
  expect(historySheetIds(window.history.state)).toHaveLength(0);
  expect(window.location.hash).toBe('#elsewhere');
});

it('does nothing when disabled (desktop, the apps)', () => {
  createRoot((d) => {
    dispose = d;
    const [open, setOpen] = createSignal(false);
    useHistorySheet(open, setOpen, { enabled: () => false });
    const length = window.history.length;
    setOpen(true);
    expect(window.history.length).toBe(length);
  });
});

it("the router reads a sheet's Back as staying on the same entry", async () => {
  window.history.replaceState(null, '', '/app/tasks');
  const history = createBrowserHistory({ base: '/app' });
  history.write(
    { path: '/tasks', search: '', hash: '', state: undefined },
    { mode: 'replace' }
  );
  const before = window.history.state.__splitRouter;
  const changes: ExternalChange[] = [];
  const unsubscribe = history.subscribe((change) => changes.push(change));

  const sheet = mountSheet();
  sheet.setOpen(true);
  // The pushed entry carries the router's own slice unchanged.
  expect(window.history.state.__splitRouter).toEqual(before);

  const pop = popped();
  window.history.back();
  await pop;
  unsubscribe();
  expect(sheet.open()).toBe(false);
  expect(window.location.pathname).toBe('/app/tasks');
  expect(changes.map((change) => change.location.path)).toEqual(['/tasks']);
  expect(window.history.state.__splitRouter).toEqual(before);
});

it('a sheet that closed just before the page leaves never steps Back after it', async () => {
  const sheet = mountSheet();
  sheet.setOpen(true);
  const back = vi.spyOn(window.history, 'back');
  try {
    // Sign-out: the wipe closes the sheet, whose Back waits for a later task;
    // the page then starts leaving. A Back now would cancel that navigation
    // and strand the signed-out app on the page it was on.
    sheet.setOpen(false);
    beginPageUnload();
    await tick();
    await tick();
    expect(back).not.toHaveBeenCalled();
  } finally {
    back.mockRestore();
    window.dispatchEvent(new Event('pageshow'));
  }
});
