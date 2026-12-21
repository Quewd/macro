import type { QuewdItem } from '@app/features/quewd-data/model';
import { describe, expect, it } from 'vitest';
import {
  childFolders,
  clientCards,
  clientFolderId,
  clientProjects,
  filterPortal,
  findClient,
  type PortalView,
  portalCounts,
  portalUrl,
  projectsWithFolders,
} from './clients-model';

const row = (
  kind: QuewdItem['kind'],
  quewdId: string,
  metadata: Record<string, unknown>
): QuewdItem => ({ kind, quewdId, metadata });

const BRANDS = [
  row('brand', 'b2', { name: 'zeta' }),
  row('brand', 'b1', { name: 'acme', slug: 'acme-co' }),
  row('brand', 'b3', { name: 'old', archived: true }),
];
const PROJECTS = [
  row('project', 'p1', { name: 'Launch', brandId: 'b1' }),
  row('project', 'p2', { name: 'Ads', brandId: 'b1' }),
  row('project', 'p3', { name: 'Other', brandId: 'b2' }),
  row('project', 'p4', { name: 'Shelved', brandId: 'b1', archived: true }),
  row('project', 'p5', {
    name: 'Trashed',
    brandId: 'b1',
    local: { hidden: 'true' },
  }),
  row('project', 'p6', {
    name: 'Moved',
    brandId: 'b1',
    local: { brandId: 'b2' },
  }),
];
const FOLDERS = [
  row('folder', 'f0', { name: 'Clients', path: 'Clients' }),
  row('folder', 'f-a0', { name: 'acme-two', path: 'Clients/acme-two' }),
  row('folder', 'f1', { name: 'acme', path: 'Clients/acme' }),
  row('folder', 'f2', { name: 'Launch', path: 'Clients/acme/Launch' }),
  row('folder', 'f3', { name: 'Promo', path: 'Clients/acme/Promo' }),
  row('folder', 'f4', { name: 'cuts', path: 'Clients/acme/Promo/cuts' }),
  row('folder', 'f5', { name: 'acme', path: 'Misc/acme' }),
  row('folder', 'f6', {
    name: 'gone',
    path: 'Clients/gone',
    local: { hidden: 'true' },
  }),
];

describe('clientCards', () => {
  it('lists live clients by name with their project counts', () => {
    expect(
      clientCards(BRANDS, PROJECTS).map((c) => [c.name, c.projectCount])
    ).toEqual([
      ['acme', 2],
      ['zeta', 2],
    ]);
  });

  it("reads the person's own edits over the import", () => {
    const renamed = row('brand', 'b9', {
      name: 'old name',
      local: { name: 'New name', archived: true },
    });
    expect(findClient([renamed], 'b9')).toMatchObject({
      name: 'New name',
      archived: true,
    });
  });
});

describe('findClient', () => {
  it('finds archived clients too, and nothing for an unknown id', () => {
    expect(findClient(BRANDS, 'b3')?.archived).toBe(true);
    expect(findClient(BRANDS, 'nope')).toBeUndefined();
  });
});

describe('clientFolderId', () => {
  it('picks the exact folder under Clients by name, never a lookalike', () => {
    expect(clientFolderId({ name: 'Acme ' }, FOLDERS)).toBe('f1');
    expect(clientFolderId({ name: 'Acme Inc' }, FOLDERS)).toBeUndefined();
    expect(clientFolderId({ name: 'Launch' }, FOLDERS)).toBeUndefined();
    expect(clientFolderId({ name: 'gone' }, FOLDERS)).toBeUndefined();
  });

  it('finds no folder when two folders share the name', () => {
    const twin = row('folder', 'f7', { name: 'ACME', path: 'Clients/ACME ' });
    expect(
      clientFolderId({ name: 'acme' }, [...FOLDERS, twin])
    ).toBeUndefined();
  });
});

describe('projects', () => {
  it('pairs quewd.com projects with their folders, then folder-only projects', () => {
    const folders = childFolders('f1', FOLDERS);
    expect(folders.map((f) => f.name)).toEqual(['Launch', 'Promo']);
    expect(
      projectsWithFolders(clientProjects(PROJECTS, 'b1'), folders)
    ).toEqual([
      { name: 'Ads', projectId: 'p2', folderId: undefined },
      { name: 'Launch', projectId: 'p1', folderId: 'f2' },
      { name: 'Promo', folderId: 'f3' },
    ]);
  });
});

describe('portal', () => {
  const file = (id: string, status: 'toReview' | 'approved') => ({
    id,
    name: id,
    size: 0,
    status,
  });
  const view: PortalView = {
    client: 'acme',
    projects: [
      { name: 'Launch', files: [file('a', 'approved'), file('b', 'toReview')] },
      { name: 'Empty', files: [] },
    ],
    files: [file('c', 'toReview')],
    truncated: false,
  };
  it('counts and filters files by status', () => {
    expect(portalCounts(view)).toEqual({ all: 3, toReview: 2, approved: 1 });
    const approved = filterPortal(view, 'approved');
    expect(approved.projects.map((p) => p.name)).toEqual(['Launch']);
    expect(approved.files).toEqual([]);
    expect(filterPortal(view, 'all').projects).toHaveLength(2);
  });
  it('builds the client address', () => {
    expect(portalUrl('https://quewd.com/', 'a b')).toBe(
      'https://quewd.com/portal/a%20b'
    );
  });
});
