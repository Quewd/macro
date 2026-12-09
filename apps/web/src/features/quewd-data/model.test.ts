import { describe, expect, it } from 'vitest';
import {
  buildFolderTree,
  clientsFromBrands,
  type QuewdItem,
  tasksForClient,
} from './model';

const item = (
  kind: QuewdItem['kind'],
  quewdId: string,
  metadata: Record<string, unknown>
): QuewdItem => ({ kind, quewdId, metadata });

describe('buildFolderTree', () => {
  it('nests by path and puts files in their folder', () => {
    const tree = buildFolderTree(
      [
        item('folder', 'b', { name: 'Originals', path: 'John Bucog/Originals' }),
        item('folder', 'a', { name: 'John Bucog', path: 'John Bucog' }),
        item('folder', 'c', { name: 'Clients', path: 'Clients' }),
      ],
      [item('file', 'f1', { name: 'x.mp4', type: 'video', size: 5, folderId: 'b' })]
    );
    expect(tree.map((n) => n.name)).toEqual(['Clients', 'John Bucog']);
    const bucog = tree[1]!;
    expect(bucog.children.map((n) => n.name)).toEqual(['Originals']);
    expect(bucog.children[0]!.files.map((f) => f.name)).toEqual(['x.mp4']);
  });

  it('keeps a folder whose parent is not listed at the top', () => {
    const tree = buildFolderTree(
      [item('folder', 'z', { name: 'Deep', path: 'Gone/Deep' })],
      []
    );
    expect(tree.map((n) => n.name)).toEqual(['Deep']);
  });
});

describe('clients and tasks', () => {
  it('lists non-archived brands by name', () => {
    const clients = clientsFromBrands([
      item('brand', '2', { name: 'Shipforce', archived: false }),
      item('brand', '1', { name: 'Old', archived: true }),
      item('brand', '3', { name: 'AllSet POS' }),
    ]);
    expect(clients.map((c) => c.name)).toEqual(['AllSet POS', 'Shipforce']);
  });

  it('narrows tasks to one client and shows all with none', () => {
    const tasks = [
      item('task', 't1', { title: 'A', brandId: 'b1' }),
      item('task', 't2', { title: 'B', brandId: 'b2' }),
    ];
    expect(tasksForClient(tasks, 'b1').map((t) => t.id)).toEqual(['t1']);
    expect(tasksForClient(tasks, undefined)).toHaveLength(2);
  });
});
