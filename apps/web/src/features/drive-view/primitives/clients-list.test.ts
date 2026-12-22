import { describe, expect, it } from 'vitest';
import { clientsListRedirect, newFolderPlace } from './clients-list';

describe('clientsListRedirect', () => {
  it('opens the Clients folder once it exists, so its client folders show', () => {
    expect(
      clientsListRedirect({
        rootView: 'clients',
        atOwnedRoot: true,
        clientsRootId: 'clients-1',
      })
    ).toBe('clients-1');
  });

  it('stays on the empty Clients list while there is no Clients folder', () => {
    expect(
      clientsListRedirect({
        rootView: 'clients',
        atOwnedRoot: true,
        clientsRootId: undefined,
      })
    ).toBeUndefined();
  });

  it('never moves Projects or a folder', () => {
    expect(
      clientsListRedirect({
        rootView: 'projects',
        atOwnedRoot: true,
        clientsRootId: 'clients-1',
      })
    ).toBeUndefined();
    expect(
      clientsListRedirect({
        rootView: 'clients',
        atOwnedRoot: false,
        clientsRootId: 'clients-1',
      })
    ).toBeUndefined();
  });
});

describe('newFolderPlace', () => {
  it('a new folder on the Clients list goes inside Clients, made first if missing', () => {
    expect(
      newFolderPlace({
        rootView: 'clients',
        atOwnedRoot: true,
        parentId: null,
        clientsRootId: undefined,
      })
    ).toBe('make-clients-root');
    expect(
      newFolderPlace({
        rootView: 'clients',
        atOwnedRoot: true,
        parentId: null,
        clientsRootId: 'clients-1',
      })
    ).toEqual({ parentId: 'clients-1' });
  });

  it('anywhere else a new folder goes where the viewer is', () => {
    expect(
      newFolderPlace({
        rootView: 'projects',
        atOwnedRoot: true,
        parentId: null,
        clientsRootId: 'clients-1',
      })
    ).toEqual({ parentId: null });
    expect(
      newFolderPlace({
        rootView: 'clients',
        atOwnedRoot: false,
        parentId: 'acme',
        clientsRootId: 'clients-1',
      })
    ).toEqual({ parentId: 'acme' });
  });
});
