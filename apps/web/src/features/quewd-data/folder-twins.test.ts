import { expect, it } from 'vitest';
import { importedOnly, pairFolders } from './folder-twins';
import { buildFolderTree, type QuewdItem } from './model';

const folder = (id: string, path: string, parentId?: string): QuewdItem => ({
  quewdId: id,
  kind: 'folder',
  metadata: { name: path.split('/').at(-1), path, parentId },
});
const tree = buildFolderTree(
  [
    folder('i-clients', 'Clients'),
    folder('i-acme', 'Clients/Acme', 'i-clients'),
    folder('i-zed', 'Clients/Zed', 'i-clients'),
    folder('i-archive', 'Archive'),
  ],
  []
);

it('pairs an empty V2 folder with the imported folder of the same path', () => {
  const twins = pairFolders(
    [
      { id: 'n-clients', name: 'clients ' },
      { id: 'n-acme', name: 'ACME', parentId: 'n-clients' },
      { id: 'n-other', name: 'Acme' },
    ],
    tree,
    'n-clients'
  );
  expect(twins.importedFor('n-clients')?.id).toBe('i-clients');
  expect(twins.importedFor('n-acme')?.id).toBe('i-acme');
  // Same name, another place: not the same folder.
  expect(twins.importedFor('n-other')).toBeUndefined();
  expect(twins.nativeFor('i-acme')).toBe('n-acme');
  expect(twins.nativeFor('i-archive')).toBeUndefined();
  expect(twins.trail('i-acme').map((n) => n.id)).toEqual([
    'i-clients',
    'i-acme',
  ]);
});

it('keeps Clients paired after it is renamed', () => {
  const twins = pairFolders(
    [{ id: 'n-clients', name: 'Customers' }],
    tree,
    'n-clients'
  );
  expect(twins.importedFor('n-clients')?.id).toBe('i-clients');
});

it('lists only the imported folders V2 does not already list', () => {
  const twins = pairFolders(
    [
      { id: 'n-clients', name: 'Clients' },
      { id: 'n-acme', name: 'Acme', parentId: 'n-clients' },
    ],
    tree,
    'n-clients'
  );
  const clients = twins.node('i-clients');
  expect(importedOnly(clients?.children ?? [], twins).map((n) => n.id)).toEqual(
    ['i-zed']
  );
});

it('does not loop on a folder cycle', () => {
  const twins = pairFolders(
    [
      { id: 'a', name: 'A', parentId: 'b' },
      { id: 'b', name: 'B', parentId: 'a' },
    ],
    tree,
    undefined
  );
  expect(twins.importedFor('a')).toBeUndefined();
});
