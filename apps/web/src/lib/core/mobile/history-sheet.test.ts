import { createRoot, createSignal } from 'solid-js';
import { afterEach, expect, it } from 'vitest';
import { historySheetIds, useHistorySheet } from './history-sheet';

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
