import { createRoot, createSignal } from 'solid-js';
import { expect, it, vi } from 'vitest';
import type { DriveState } from '../core/types';

// A history entry saved while folders were open in the Assets sidebar.
const entry = vi.hoisted(() => ({ saved: undefined as unknown }));
vi.mock('@components/app/split-layout/entry-state', async () => {
  const { createSignal: signal } = await import('solid-js');
  return {
    useEntryState: <T>(_key: string, options: { default: T }) =>
      signal<T>((entry.saved as T | undefined) ?? options.default),
  };
});

import {
  createDriveViewState,
  type DriveRouteState,
} from './drive-route-state';

it('Favorites, Projects and folders start closed: a restored entry never reopens them', () => {
  const location: DriveState['location'] = { kind: 'tab', tab: 'owned' };
  entry.saved = {
    location,
    search: '',
    expandedFolderIds: ['product', 'engineering'],
    favoritesOpen: true,
    databasesOpen: true,
    rootOpen: true,
    rootView: 'projects',
  };
  const [selection] = createSignal({ location });
  const route = {
    selection,
    navigate: vi.fn(),
    setSearch: vi.fn(),
  } as unknown as DriveRouteState;
  createRoot((dispose) => {
    const state = createDriveViewState(route, () => undefined);
    expect(state.value()).toMatchObject({
      expandedFolderIds: [],
      favoritesOpen: false,
      rootOpen: false,
      rootView: 'categories',
    });
    dispose();
  });
});

it('reports a place change that came from outside, never its own', () => {
  entry.saved = undefined;
  const trash = {
    location: { kind: 'tab', tab: 'trash' },
  } as unknown as ReturnType<DriveRouteState['selection']>;
  const owned: DriveState['location'] = { kind: 'tab', tab: 'owned' };
  const [selection, setSelection] = createSignal(trash);
  const route = {
    selection,
    navigate: (location: DriveState['location']) =>
      setSelection((current) => ({ ...current, location })),
    setSearch: vi.fn(),
  } as unknown as DriveRouteState;
  const changed = vi.fn();
  const [state, dispose] = createRoot((dispose) => [
    createDriveViewState(route, changed),
    dispose,
  ]);
  state.setValue((current) => ({ ...current, location: owned }));
  expect(changed).not.toHaveBeenCalled();
  // The browser's Back.
  setSelection(trash);
  expect(changed).toHaveBeenCalledTimes(1);
  dispose();
});

it('the Projects list has its own address: Back returns to the landing, a link opens it', () => {
  entry.saved = undefined;
  const owned: DriveState['location'] = { kind: 'tab', tab: 'owned' };
  type Selection = ReturnType<DriveRouteState['selection']>;
  // A browser history of Drive addresses.
  const landing = { location: owned, rootView: 'categories' } as Selection;
  const [entries, setEntries] = createSignal<Selection[]>([landing]);
  const [index, setIndex] = createSignal(0);
  const selection = () => entries()[index()] ?? landing;
  const route = {
    selection,
    navigate: vi.fn(),
    setSearch: (
      search: { root: DriveState['rootView'] },
      options: { history: 'push' | 'replace' }
    ) => {
      const next = { ...selection(), rootView: search.root } as Selection;
      if (options.history === 'replace') {
        setEntries((all) => all.map((e, i) => (i === index() ? next : e)));
        return;
      }
      setEntries((all) => [...all.slice(0, index() + 1), next]);
      setIndex((at) => at + 1);
    },
  } as unknown as DriveRouteState;
  const [state, dispose] = createRoot((dispose) => [
    createDriveViewState(route, () => undefined),
    dispose,
  ]);

  // Opening the Projects card adds one step holding the folder list.
  state.setValue((current) => ({ ...current, rootView: 'projects' }));
  expect(entries().map((e) => e.rootView)).toEqual(['categories', 'projects']);
  expect(state.value().rootView).toBe('projects');

  // The browser's Back shows the landing again.
  setIndex(0);
  expect(state.value().rootView).toBe('categories');
  dispose();

  // A reload or pasted link of the Projects address opens the folder list.
  const [linked] = createSignal({
    location: owned,
    rootView: 'projects',
  } as Selection);
  createRoot((dispose) => {
    const opened = createDriveViewState(
      { ...route, selection: linked } as DriveRouteState,
      () => undefined
    );
    expect(opened.value().rootView).toBe('projects');
    dispose();
  });
});
