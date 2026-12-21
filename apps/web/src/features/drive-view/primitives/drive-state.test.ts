import { createSignal } from 'solid-js';
import { expect, it, vi } from 'vitest';
import type { DriveState } from '../core/types';
import { createDriveState } from './drive-state';

const start: DriveState = {
  location: { kind: 'tab', tab: 'owned' },
  scope: 'default',
  sort: 'modified',
  facets: {},
  search: '',
  expandedFolderIds: [],
  favoritesOpen: false,
  databasesOpen: true,
  rootOpen: false,
  rootView: 'categories',
} as unknown as DriveState;

function setup() {
  const [state, setState] = createSignal(start);
  const pushed = vi.fn((next: DriveState) => setState(() => next));
  const replaced = vi.fn((next: DriveState) => setState(() => next));
  const drive = createDriveState({
    state,
    setState: ((next: DriveState | ((s: DriveState) => DriveState)) =>
      pushed(typeof next === 'function' ? next(state()) : next)) as never,
    replaceState: replaced,
    folders: () => [],
    list: { reset: () => undefined },
    showList: () => undefined,
  });
  return { drive, state, pushed, replaced };
}

it('a passing root-view change adds no history step', () => {
  const { drive, state, pushed, replaced } = setup();
  drive.setRootView('projects', { replace: true });
  expect(replaced).toHaveBeenCalledTimes(1);
  expect(pushed).not.toHaveBeenCalled();
  expect(state().rootView).toBe('projects');
});

it('opening Projects by choice is a history step', () => {
  const { drive, pushed, replaced } = setup();
  drive.setRootView('projects');
  expect(pushed).toHaveBeenCalledTimes(1);
  expect(replaced).not.toHaveBeenCalled();
});

it('the Clients list hands over to the Clients folder in place', () => {
  const { drive, state, pushed, replaced } = setup();
  drive.replaceWithFolder('clients-1');
  expect(replaced).toHaveBeenCalledTimes(1);
  expect(pushed).not.toHaveBeenCalled();
  expect(state().location).toEqual({ kind: 'folder', id: 'clients-1' });
});
