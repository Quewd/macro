import {
  closeQuewdFolders,
  openQuewdFolder,
  quewdFolderId,
  quewdFolderOpen,
  setAssetsSideView,
  shownQuewdFolder,
} from '@app/features/quewd-data/sounds-open';
import { createRoot, createSignal } from 'solid-js';
import { beforeEach, expect, it } from 'vitest';
import { linkAssetsPagesToAddress } from './assets-address';
import { shownSideView } from './side-view-address';

type Entry = { imported: string; view: string };

/** A browser history of Assets addresses, with Back; each write is one step. */
function fakeHistory(start: Entry) {
  const [entries, setEntries] = createSignal([start]);
  const [index, setIndex] = createSignal(0);
  const read = () => entries()[index()] ?? start;
  return {
    read,
    write: (patch: Partial<Entry>) => {
      const next = { ...read(), ...patch };
      setEntries((all) => [...all.slice(0, index() + 1), next]);
      setIndex((at) => at + 1);
    },
    back: () => setIndex((at) => Math.max(0, at - 1)),
    entries,
  };
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

beforeEach(() => closeQuewdFolders());

it('imported folder to Media is one step, and Back reopens the folder', async () => {
  const history = fakeHistory({ imported: '', view: '' });
  const dispose = createRoot((dispose) => {
    linkAssetsPagesToAddress(history);
    return dispose;
  });
  openQuewdFolder('studio');
  await flush();
  setAssetsSideView('media');
  await flush();
  expect(history.entries()).toEqual([
    { imported: '', view: '' },
    { imported: 'studio', view: '' },
    { imported: '', view: 'media' },
  ]);
  expect(shownSideView()).toBe('media');

  history.back();
  await flush();
  expect(quewdFolderOpen()).toBe(true);
  expect(quewdFolderId()).toBe('studio');
  expect(shownSideView()).toBe('');
  dispose();
});

it('Media to an imported folder keeps the folder open', async () => {
  const history = fakeHistory({ imported: '', view: '' });
  const dispose = createRoot((dispose) => {
    linkAssetsPagesToAddress(history);
    return dispose;
  });
  setAssetsSideView('media');
  await flush();
  openQuewdFolder('studio');
  await flush();
  expect(shownQuewdFolder()).toBe('studio');
  expect(history.read()).toEqual({ imported: 'studio', view: '' });
  expect(history.entries()).toHaveLength(3);
  dispose();
});
