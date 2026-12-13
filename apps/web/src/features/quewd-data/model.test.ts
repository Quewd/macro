import { describe, expect, it } from 'vitest';
import {
  buildFolderTree,
  clientsFromBrands,
  filterQuewdTree,
  type QuewdItem,
  sharedFolderNames,
  splitQuewdCategories,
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
        item('folder', 'b', {
          name: 'Originals',
          path: 'John Bucog/Originals',
        }),
        item('folder', 'a', { name: 'John Bucog', path: 'John Bucog' }),
        item('folder', 'c', { name: 'Clients', path: 'Clients' }),
      ],
      [
        item('file', 'f1', {
          name: 'x.mp4',
          type: 'video',
          size: 5,
          folderId: 'b',
        }),
      ]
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

describe('imported categories', () => {
  const folders = [
    item('folder', 'c', { name: 'Clients', path: 'Clients' }),
    item('folder', 'c1', { name: 'shipforce', path: 'Clients/shipforce' }),
    item('folder', 'c2', { name: 'allset', path: 'Clients/allset' }),
    item('folder', 'c1a', { name: 'Edits', path: 'Clients/shipforce/Edits' }),
    item('folder', 'p1', { name: 'John Bucog', path: 'John Bucog' }),
    item('folder', 'p2', { name: 'Quewd', path: 'Quewd' }),
    item('folder', 'p3', { name: 'Deep', path: 'Gone/Deep' }),
  ];
  const files = [
    item('file', 'f1', { name: 'rules.pdf', folderId: 'c' }),
    item('file', 'f2', { name: 'cut.mp4', folderId: 'c1a' }),
    item('file', 'f3', { name: 'reel.mp4', folderId: 'p2' }),
  ];
  const cats = () => splitQuewdCategories(buildFolderTree(folders, files));

  it('puts folders directly inside Clients under Clients, everything else under Projects', () => {
    const { clients, projects } = cats();
    expect(clients.map((n) => n.name)).toEqual(['allset', 'shipforce']);
    expect(projects.map((n) => n.name).sort()).toEqual([
      'Deep',
      'John Bucog',
      'Quewd',
    ]);
  });

  it('treats a top folder named Quewd as an ordinary project', () => {
    expect(
      cats().projects.some((n) => n.id === 'p2' && n.files.length === 1)
    ).toBe(true);
  });

  it('keeps files directly in Clients, and subfolders of a client', () => {
    const { clients, clientFiles } = cats();
    expect(clientFiles.map((f) => f.name)).toEqual(['rules.pdf']);
    expect(
      clients.find((n) => n.id === 'c1')!.children[0]!.files[0]!.name
    ).toBe('cut.mp4');
  });

  it('loses nothing: every folder and file shows once', () => {
    const { clients, clientFiles, projects } = cats();
    const ids = new Set<string>(['c']); // the Clients folder itself is the category
    const walk = (n: ReturnType<typeof buildFolderTree>[number]) => {
      ids.add(n.id);
      n.files.forEach((f) => ids.add(f.id));
      n.children.forEach(walk);
    };
    [...clients, ...projects].forEach(walk);
    clientFiles.forEach((f) => ids.add(f.id));
    expect([...ids].sort()).toEqual(
      [...folders, ...files].map((i) => i.quewdId).sort()
    );
  });

  it('filters by name, keeping the path to a match', () => {
    const { clients } = cats();
    const hit = filterQuewdTree(clients, 'cut');
    expect(hit.map((n) => n.name)).toEqual(['shipforce']);
    expect(hit[0]!.children[0]!.files.map((f) => f.name)).toEqual(['cut.mp4']);
    expect(filterQuewdTree(clients, '')).toBe(clients);
  });

  it('reports names a V2 folder and an imported folder share', () => {
    expect(sharedFolderNames(['Shipforce', 'x'], cats().clients)).toEqual([
      'shipforce',
    ]);
  });
});
