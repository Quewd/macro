import { expect, it } from 'vitest';
import { driveHeaderTitle } from './drive-tab-title';

const owned = { kind: 'tab', tab: 'owned' } as const;

it('every Assets place names itself in the header', () => {
  const title = (args: Partial<Parameters<typeof driveHeaderTitle>[0]>) =>
    driveHeaderTitle({
      sideView: undefined,
      location: owned,
      rootView: 'categories',
      ...args,
    });
  expect(title({})).toBe('My Assets');
  expect(title({ rootView: 'projects' })).toBe('Projects');
  expect(title({ rootView: 'clients' })).toBe('Clients');
  expect(title({ sideView: 'recordings' })).toBe('Recordings');
  expect(title({ sideView: 'media' })).toBe('Media');
  expect(title({ location: { kind: 'tab', tab: 'starred' } })).toBe('Starred');
  expect(title({ location: { kind: 'tab', tab: 'shared' } })).toBe('Shared');
});

it('a folder names itself, not "My Assets"', () => {
  expect(
    driveHeaderTitle({
      sideView: undefined,
      location: { kind: 'folder', id: 'acme' },
      rootView: 'categories',
      folderName: 'Acme',
    })
  ).toBe('Acme');
});
