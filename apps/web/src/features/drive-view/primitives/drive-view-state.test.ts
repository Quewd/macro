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
    rootView: 'files',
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
