import { describe, expect, it } from 'vitest';
import {
  findClientsRoot,
  rootProjectFolders,
  rootViewItems,
  splitAssetCategories,
} from './asset-categories';
import { buildFolderTree } from './folder-tree';

const ME = 'me';
const FOLDERS = [
  {
    id: 'c',
    name: 'clients',
    parentId: null,
    userId: ME,
    createdAt: '2026-01-02',
  },
  { id: 'a', name: 'acme', parentId: 'c', userId: ME },
  { id: 'b', name: 'bob', parentId: 'c', userId: ME },
  { id: 'p', name: 'Promo', parentId: null, userId: ME },
  { id: 'q', name: 'Ads', parentId: null, userId: ME },
  { id: 'x', name: 'Clients', parentId: null, userId: 'them' },
];

describe('asset categories', () => {
  it('finds my top-level Clients folder whatever its case', () => {
    expect(findClientsRoot(FOLDERS, ME)?.id).toBe('c');
    expect(findClientsRoot(FOLDERS.slice(1, 5), ME)).toBeUndefined();
  });

  it('with two Clients folders the oldest always wins', () => {
    const newer = {
      id: 'c2',
      name: 'Clients',
      parentId: null,
      userId: ME,
      createdAt: '2026-03-01',
    };
    expect(findClientsRoot([newer, ...FOLDERS], ME)?.id).toBe('c');
    expect(findClientsRoot([...FOLDERS, newer], ME)?.id).toBe('c');
  });

  it('splits client folders from projects', () => {
    const { clients, projects } = splitAssetCategories(
      buildFolderTree(FOLDERS.filter((f) => f.userId === ME)),
      'c'
    );
    expect(clients.map((n) => n.id)).toEqual(['a', 'b']);
    expect(projects.map((n) => n.id)).toEqual(['q', 'p']);
  });

  it('every root is a project when there is no Clients folder', () => {
    const tree = buildFolderTree(FOLDERS.filter((f) => f.id === 'p'));
    expect(splitAssetCategories(tree, undefined).projects).toHaveLength(1);
    expect(splitAssetCategories(tree, undefined).clients).toHaveLength(0);
  });

  it('lists my top-level folders other than Clients for the Assets root, by name', () => {
    expect(rootProjectFolders(FOLDERS, ME, 'c').map((f) => f.id)).toEqual([
      'q',
      'p',
    ]);
    // A folder made a moment ago is there before anything else is known.
    expect(
      rootProjectFolders(
        [...FOLDERS, { id: 'n', name: 'New one', parentId: null, userId: ME }],
        ME,
        'c'
      ).map((f) => f.name)
    ).toEqual(['Ads', 'New one', 'Promo']);
  });
});

describe('rootViewItems: Clients and Projects open their own contents', () => {
  const items = [
    { id: 'clients-root' },
    { id: 'acme-project' },
    { id: 'starter-doc' },
  ];

  it('Projects lists every top-level item except the Clients folder', () => {
    expect(
      rootViewItems(items, 'projects', 'clients-root', false).map((i) => i.id)
    ).toEqual(['acme-project', 'starter-doc']);
  });

  it('Clients, before a Clients folder exists, lists nothing of Projects', () => {
    expect(rootViewItems(items, 'clients', undefined, false)).toEqual([]);
  });

  it('Clients and Projects never list the same thing', () => {
    const projects = rootViewItems(items, 'projects', undefined, false);
    const clients = rootViewItems(items, 'clients', undefined, false);
    expect(projects).not.toEqual(clients);
  });

  it('a search or filter shows its results whatever the view', () => {
    expect(rootViewItems(items, 'clients', 'clients-root', true)).toEqual(
      items
    );
    expect(rootViewItems(items, 'categories', undefined, false)).toEqual(items);
  });
});
