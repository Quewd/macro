import {
  closeQuewdFolders,
  openQuewdFolder,
  shownQuewdFolder,
} from '@app/features/quewd-data/sounds-open';
import { createRoot, createSignal } from 'solid-js';
import { beforeEach, expect, it } from 'vitest';
import { linkImportedFolderToAddress } from './imported-folder-address';

/** A browser history of folder ids, with Back and Forward. */
function fakeHistory(start: string) {
  const [entries, setEntries] = createSignal([start]);
  const [index, setIndex] = createSignal(0);
  return {
    read: () => entries()[index()] ?? '',
    write: (id: string) => {
      setEntries((all) => [...all.slice(0, index() + 1), id]);
      setIndex((at) => at + 1);
    },
    back: () => setIndex((at) => Math.max(0, at - 1)),
    forward: () => setIndex((at) => Math.min(entries().length - 1, at + 1)),
    entries,
  };
}

const flush = () => Promise.resolve();

beforeEach(() => closeQuewdFolders());

it('each folder opened adds one step; Back and Forward show them again', async () => {
  const history = fakeHistory('');
  const dispose = createRoot((dispose) => {
    linkImportedFolderToAddress(history);
    return dispose;
  });
  openQuewdFolder('studio');
  await flush();
  openQuewdFolder('portfolio');
  await flush();
  expect(history.entries()).toEqual(['', 'studio', 'portfolio']);

  history.back();
  await flush();
  expect(shownQuewdFolder()).toBe('studio');
  history.back();
  await flush();
  expect(shownQuewdFolder()).toBe('');
  history.forward();
  history.forward();
  await flush();
  expect(shownQuewdFolder()).toBe('portfolio');
  // Following the address adds no steps of its own.
  expect(history.entries()).toEqual(['', 'studio', 'portfolio']);
  dispose();
});

it('a reload or a link opens the folder the address names', async () => {
  const history = fakeHistory('portfolio');
  const dispose = createRoot((dispose) => {
    linkImportedFolderToAddress(history);
    return dispose;
  });
  await flush();
  expect(shownQuewdFolder()).toBe('portfolio');
  expect(history.entries()).toEqual(['portfolio']);
  dispose();
});

it('leaving the imported folder for another page is a step too', async () => {
  const history = fakeHistory('');
  const dispose = createRoot((dispose) => {
    linkImportedFolderToAddress(history);
    return dispose;
  });
  openQuewdFolder('studio');
  await flush();
  closeQuewdFolders();
  await flush();
  expect(history.entries()).toEqual(['', 'studio', '']);
  history.back();
  await flush();
  expect(shownQuewdFolder()).toBe('studio');
  dispose();
});
