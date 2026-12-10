import { describe, expect, it } from 'vitest';
import {
  buildHomeSectionRows,
  DEFAULT_HOME_SECTIONS_LAYOUT,
  HOME_RECENTS_LIMIT,
  type HomeSectionEntity,
  type HomeSectionsLayout,
} from './home-sections';

type Row = HomeSectionEntity & { sortTs: string };

const NOW = new Date('2026-12-10T15:00:00Z');

const doc = (id: string, name: string, minutesAgo: number): Row => ({
  type: 'document',
  id,
  name,
  sortTs: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(),
});

const build = (
  entities: Row[],
  options: {
    pinned?: string[];
    layout?: Partial<HomeSectionsLayout>;
    hasMore?: boolean;
    unread?: string[];
  } = {}
) =>
  buildHomeSectionRows({
    entities,
    lastActivity: (entity) => entity.sortTs,
    pinOrder: (entity) => {
      const index = (options.pinned ?? []).indexOf(entity.id);
      return index === -1 ? undefined : index;
    },
    layout: { ...DEFAULT_HOME_SECTIONS_LAYOUT, ...options.layout },
    hasMore: options.hasMore ?? false,
    isUnread: options.unread
      ? (entity) => options.unread?.includes(entity.id) ?? false
      : undefined,
    now: NOW,
  });

const shape = (rows: ReturnType<typeof build>) =>
  rows.map((row) => {
    if (row.kind === 'section-header') return `#${row.sectionId}`;
    if (row.kind === 'group-header') return `~${row.label}`;
    if (row.kind === 'load-more') return 'view-all';
    return row.entity.id;
  });

describe('buildHomeSectionRows', () => {
  it('lists Pinned in pin order, then a flat Recents by last activity', () => {
    const rows = build(
      [doc('a', 'A', 30), doc('b', 'B', 5), doc('c', 'C', 600)],
      { pinned: ['c', 'a'] }
    );
    expect(shape(rows)).toEqual(['#pinned', 'c', 'a', '#recents', 'b']);
  });

  it('has no time-bucket headers by default and no Pinned without pins', () => {
    const rows = build([doc('a', 'A', 1), doc('b', 'B', 60 * 30)]);
    expect(shape(rows)).toEqual(['#recents', 'a', 'b']);
  });

  it('caps Recents and adds View all; View all lists everything', () => {
    const many = Array.from({ length: 25 }, (_, i) => doc(`d${i}`, `D${i}`, i));
    const capped = build(many);
    expect(capped.filter((row) => row.kind === 'entity')).toHaveLength(
      HOME_RECENTS_LIMIT
    );
    expect(shape(capped).at(-1)).toBe('view-all');

    const all = build(many, { layout: { expanded: true } });
    expect(all.filter((row) => row.kind === 'entity')).toHaveLength(25);
    expect(shape(all)).not.toContain('view-all');
  });

  it('offers View all while the server has more rows', () => {
    expect(shape(build([doc('a', 'A', 1)], { hasMore: true }))).toEqual([
      '#recents',
      'a',
      'view-all',
    ]);
  });

  it('folds a collapsed section to its header', () => {
    const rows = build([doc('a', 'A', 1), doc('b', 'B', 2)], {
      pinned: ['a'],
      layout: { collapsed: ['pinned', 'recents'] },
    });
    expect(shape(rows)).toEqual(['#pinned', '#recents']);
  });

  it('sorts Recents by name and groups by date on request', () => {
    const entities = [doc('a', 'beta', 1), doc('b', 'Alpha', 60 * 30)];
    expect(shape(build(entities, { layout: { sortBy: 'name' } }))).toEqual([
      '#recents',
      'b',
      'a',
    ]);
    const grouped = shape(build(entities, { layout: { groupBy: 'date' } }));
    expect(grouped[0]).toBe('#recents');
    expect(grouped.filter((item) => item.startsWith('~'))).toHaveLength(2);
  });

  it('is empty when Home has nothing, so the empty state shows', () => {
    expect(build([])).toEqual([]);
  });

  it('lifts unread rows to the top of Recents, newest unread first', () => {
    const rows = build(
      [
        doc('a', 'A', 1),
        doc('b', 'B', 30),
        doc('c', 'C', 600),
        doc('d', 'D', 60 * 50),
        doc('p', 'P', 2),
      ],
      { pinned: ['p'], unread: ['c', 'd', 'p'] }
    );
    // Pinned keeps its place; Recents leads with unread c (newer), then d.
    expect(shape(rows)).toEqual([
      '#pinned',
      'p',
      '#recents',
      'c',
      'd',
      'a',
      'b',
    ]);
  });

  it('keeps unread rows above the date groups and the name sort', () => {
    const entities = [doc('a', 'Alpha', 1), doc('z', 'Zed', 60 * 30)];
    expect(
      shape(build(entities, { unread: ['z'], layout: { sortBy: 'name' } }))
    ).toEqual(['#recents', 'z', 'a']);
    const grouped = shape(
      build(entities, { unread: ['z'], layout: { groupBy: 'date' } })
    );
    expect(grouped.slice(0, 2)).toEqual(['#recents', 'z']);
    expect(grouped.filter((item) => item.startsWith('~'))).toHaveLength(1);
  });
});
