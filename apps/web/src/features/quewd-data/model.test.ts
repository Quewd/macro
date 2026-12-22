import { describe, expect, it } from 'vitest';
import {
  buildFolderTree,
  buildQuewdCategories,
  clientsFromBrands,
  compareNames,
  filterQuewdTree,
  foldersAboveMatches,
  type QuewdFile,
  type QuewdFolderNode,
  type QuewdItem,
  quewdClientTaskRows,
  quewdFileExtension,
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

describe('a Quewd client on the Active and Past tabs', () => {
  const NOW = Date.parse('2026-12-21T12:00:00Z');
  const tasks = [
    item('task', 'open', {
      title: 'Open',
      brandId: 'b1',
      stage: 'In Progress',
      deadline: '2026-12-30T00:00:00Z',
    }),
    item('task', 'late', {
      title: 'Late',
      brandId: 'b1',
      stage: 'To Do',
      deadline: '2026-12-01T00:00:00Z',
    }),
    item('task', 'nodate', {
      title: 'No date',
      brandId: 'b1',
      stage: 'In Revisions',
    }),
    item('task', 'review', {
      title: 'Delivered',
      brandId: 'b1',
      stage: 'Client Approval',
      deadline: '2026-12-01T00:00:00Z',
    }),
    item('task', 'done', {
      title: 'Done',
      brandId: 'b1',
      stage: 'Completed',
      updatedAt: '2026-12-10T00:00:00Z',
    }),
    item('task', 'approved', {
      title: 'Approved',
      brandId: 'b1',
      stage: 'Approved',
      updatedAt: '2026-12-12T00:00:00Z',
    }),
    item('task', 'posted', {
      title: 'Posted',
      brandId: 'b1',
      stage: ' posted ',
    }),
    item('task', 'cancel', {
      title: 'Canceled',
      brandId: 'b1',
      stage: 'Cancelled',
      updatedAt: '2026-12-20T00:00:00Z',
    }),
    item('task', 'other', {
      title: 'Other client',
      brandId: 'b2',
      stage: 'In Progress',
    }),
  ];
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id);
  const FINISHED = ['done', 'approved', 'posted', 'cancel'];

  it('never lists finished work under Active, whatever slice is picked', () => {
    for (const slice of ['all', 'late', 'incomplete', 'delivered'] as const) {
      for (const client of ['b1', undefined]) {
        const rows = ids(
          quewdClientTaskRows(tasks, client, 'active', slice, NOW)
        );
        for (const id of FINISHED) expect(rows).not.toContain(id);
      }
    }
    expect(ids(quewdClientTaskRows(tasks, 'b1', 'active', 'all', NOW))).toEqual(
      ['open', 'late', 'nodate', 'review']
    );
  });

  it('slices Active like legacy: Late and Incomplete leave delivered work out', () => {
    expect(
      ids(quewdClientTaskRows(tasks, 'b1', 'active', 'late', NOW))
    ).toEqual(['late']);
    expect(
      ids(quewdClientTaskRows(tasks, 'b1', 'active', 'incomplete', NOW))
    ).toEqual(['nodate']);
    expect(
      ids(quewdClientTaskRows(tasks, 'b1', 'active', 'delivered', NOW))
    ).toEqual(['review']);
  });

  it('lists Past as completed, newest first, then canceled', () => {
    expect(ids(quewdClientTaskRows(tasks, 'b1', 'past', 'all', NOW))).toEqual([
      'approved',
      'done',
      'posted',
      'cancel',
    ]);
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

describe('every row shows exactly once', () => {
  // Rows the sidebar must keep: nested, a file with no folder, a file whose
  // folder is not listed, and two top-level projects of the same name.
  const folders = [
    item('folder', 'c', { name: 'Clients', path: 'Clients' }),
    item('folder', 'c1', {
      name: 'shipforce',
      path: 'Clients/shipforce',
      parentId: 'c',
    }),
    item('folder', 'ta', { name: 'Tasks', path: 'Tasks' }),
    item('folder', 'tb', { name: 'Tasks', path: 'Tasks' }),
    item('folder', 'ta1', { name: 'Cuts', path: 'Tasks/Cuts', parentId: 'ta' }),
    item('folder', 'tb1', {
      name: 'Drafts',
      path: 'Tasks/Drafts',
      parentId: 'tb',
    }),
  ];
  const files = [
    item('file', 'f-none', { name: 'loose.mp4', type: 'video', size: 1 }),
    item('file', 'f-lost', {
      name: 'lost.mp4',
      type: 'video',
      size: 1,
      folderId: 'not-listed',
    }),
    item('file', 'f-c', { name: 'in-clients.pdf', size: 1, folderId: 'c' }),
    item('file', 'f-c1', { name: 'a.mp4', size: 1, folderId: 'c1' }),
    item('file', 'f-ta1', { name: 'b.mp4', size: 1, folderId: 'ta1' }),
    item('file', 'f-tb', { name: 'c.mp4', size: 1, folderId: 'tb' }),
    item('file', 'f-tb1', { name: 'd.mp4', size: 1, folderId: 'tb1' }),
  ];
  const ids = () => {
    const cats = buildQuewdCategories(folders, files);
    const seen: string[] = [];
    const walk = (n: ReturnType<typeof buildFolderTree>[number]) => {
      seen.push(n.id, ...n.files.map((f) => f.id));
      n.children.forEach(walk);
    };
    [...cats.clients, ...cats.projects].forEach(walk);
    seen.push(
      ...cats.clientFiles.map((f) => f.id),
      ...cats.projectFiles.map((f) => f.id)
    );
    return { seen, cats };
  };

  it('shows every file row once, folder-less and unlisted-folder files included', () => {
    const { seen } = ids();
    const fileIds = seen.filter((i) => i.startsWith('f-')).sort();
    expect(fileIds).toEqual(files.map((f) => f.quewdId).sort());
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('puts folder-less and unlisted-folder files at the foot of Projects', () => {
    expect(
      ids()
        .cats.projectFiles.map((f) => f.id)
        .sort()
    ).toEqual(['f-lost', 'f-none']);
  });

  it('loses no folder when two top-level projects share a name, and nests by parentId', () => {
    const { seen, cats } = ids();
    for (const id of ['ta', 'tb', 'ta1', 'tb1', 'c1'])
      expect(seen).toContain(id);
    const ta = cats.projects.find((n) => n.id === 'ta')!;
    const tb = cats.projects.find((n) => n.id === 'tb')!;
    expect(ta.children.map((n) => n.id)).toEqual(['ta1']);
    expect(tb.children.map((n) => n.id)).toEqual(['tb1']);
  });

  it('loses nothing when twins have no parentId (older rows), though children may sit under either twin', () => {
    const old = folders.map((f) => ({
      ...f,
      metadata: { ...f.metadata, parentId: undefined },
    }));
    const cats = buildQuewdCategories(old, files);
    const all: string[] = [];
    const walk = (n: ReturnType<typeof buildFolderTree>[number]) => {
      all.push(n.id, ...n.files.map((f) => f.id));
      n.children.forEach(walk);
    };
    [...cats.clients, ...cats.projects].forEach(walk);
    all.push(
      ...cats.clientFiles.map((f) => f.id),
      ...cats.projectFiles.map((f) => f.id)
    );
    expect(all.filter((i) => i.startsWith('f-')).sort()).toEqual(
      files.map((f) => f.quewdId).sort()
    );
    for (const id of ['ta', 'tb', 'ta1', 'tb1']) expect(all).toContain(id);
  });

  it('keeps folders whose parent ids form a cycle', () => {
    const cyc = [
      item('folder', 'x', { name: 'X', path: 'X', parentId: 'y' }),
      item('folder', 'y', { name: 'Y', path: 'Y', parentId: 'x' }),
    ];
    const cats = buildQuewdCategories(cyc, []);
    expect(cats.projects.length).toBeGreaterThan(0);
    const all: string[] = [];
    const walk = (n: ReturnType<typeof buildFolderTree>[number]) => {
      all.push(n.id);
      n.children.forEach(walk);
    };
    cats.projects.forEach(walk);
    expect(all.sort()).toEqual(['x', 'y']);
  });
});

describe('very large lists', () => {
  it('handles 200,000 files directly inside Clients without throwing', () => {
    const folders = [item('folder', 'c', { name: 'Clients', path: 'Clients' })];
    const files = Array.from({ length: 200_000 }, (_, i) =>
      item('file', `f${i}`, { name: `f${i}.mp4`, size: 1, folderId: 'c' })
    );
    const cats = buildQuewdCategories(folders, files);
    expect(cats.clientFiles).toHaveLength(200_000);
  });
});

describe('quewdFileExtension', () => {
  const f = (over: Partial<QuewdFile>): QuewdFile => ({
    id: 'a',
    name: 'x',
    type: 'document',
    size: 1,
    ...over,
  });
  it('prefers the name extension, then mime, then the coarse type', () => {
    expect(quewdFileExtension(f({ name: 'Shot.PNG' }))).toBe('png');
    expect(
      quewdFileExtension(f({ name: 'noext', mime: 'video/quicktime' }))
    ).toBe('mov');
    expect(quewdFileExtension(f({ name: 'noext', mime: 'audio/flac' }))).toBe(
      'mp3'
    );
    expect(quewdFileExtension(f({ name: 'noext', type: 'video' }))).toBe('mp4');
    expect(quewdFileExtension(f({ name: 'noext' }))).toBe('');
  });
});

describe('foldersAboveMatches', () => {
  const folder = (id: string, name: string, children: QuewdFolderNode[] = []) =>
    ({ id, name, children, files: [] }) as unknown as QuewdFolderNode;

  it('opens only the folders above a match', () => {
    const tree = [
      folder('a', 'Studio', [folder('b', 'Reels', [folder('c', 'work')])]),
      folder('d', 'work', [folder('e', 'cuts')]),
    ];
    expect([...foldersAboveMatches(tree, 'work')].sort()).toEqual(['a', 'b']);
    expect(foldersAboveMatches(tree, ' ').size).toBe(0);
  });

  it('opens none when a matching folder would draw thousands of rows', () => {
    const many = Array.from({ length: 300 }, (_, i) => folder(`${i}`, `n${i}`));
    const clips = folder('clips', 'Clips', [...many, folder('x', 'clip 7')]);
    expect(foldersAboveMatches([clips], 'clip').size).toBe(0);
  });

  it('opens none when the search matches much of the library', () => {
    const many = Array.from({ length: 300 }, (_, i) => folder(`${i}`, `t${i}`));
    expect(foldersAboveMatches([folder('top', 'x', many)], 't').size).toBe(0);
  });
});

it('sorts folder names by number', () => {
  const names = ['101', '57', '59'].map((name) => ({ name }));
  expect(names.sort(compareNames).map(({ name }) => name)).toEqual([
    '57',
    '59',
    '101',
  ]);
});
