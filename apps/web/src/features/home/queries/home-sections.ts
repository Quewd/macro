import {
  createSoupEntityRow,
  createSoupGroupHeaderRow,
  createSoupLoadMoreRow,
  createSoupSectionHeaderRow,
  type SoupEntityIdentity,
  type SoupRow,
} from '@app/features/soup';
import { match } from 'ts-pattern';
import { unreadFirst } from '../core/unread-first';
import {
  homeDateBucket,
  homeDateBucketRank,
  homeTimestamp,
} from './home-date-buckets';

/** What a row needs to be placed: identity, a name to sort by. */
export type HomeSectionEntity = SoupEntityIdentity & { name?: string | null };

/** Home's sidebar list, as Claude's: Pinned, then Recents. */
export type HomeSectionId = 'pinned' | 'recents';
export type HomeRecentsSort = 'activity' | 'name';
export type HomeRecentsGroup = 'none' | 'date';

/** Recents shows this many rows, then "View all". */
export const HOME_RECENTS_LIMIT = 20;
export const HOME_VIEW_ALL_SCOPE = 'home-recents';

export type HomeSectionsLayout = {
  collapsed: readonly HomeSectionId[];
  sortBy: HomeRecentsSort;
  groupBy: HomeRecentsGroup;
  /** Recents lists every loaded row instead of the first twenty. */
  expanded: boolean;
};

export const DEFAULT_HOME_SECTIONS_LAYOUT: HomeSectionsLayout = {
  collapsed: [],
  sortBy: 'activity',
  groupBy: 'none',
  expanded: false,
};

function sortRecents<T extends HomeSectionEntity>(
  entities: T[],
  sortBy: HomeRecentsSort,
  lastActivity: (entity: T) => unknown
): T[] {
  const activity = (entity: T) =>
    homeTimestamp(lastActivity(entity)) ?? -Infinity;
  return match(sortBy)
    .with('activity', () =>
      [...entities].sort((a, b) => activity(b) - activity(a))
    )
    .with('name', () =>
      [...entities].sort((a, b) =>
        (a.name ?? '').localeCompare(b.name ?? '', undefined, {
          sensitivity: 'base',
        })
      )
    )
    .exhaustive(() => entities);
}

/**
 * Rows for Home's sidebar: a Pinned section (the viewer's pins, in pin order)
 * and a flat Recents section of everything else. Each section folds from its
 * header; Recents stops at twenty rows with a "View all" row while more exist.
 */
export function buildHomeSectionRows<T extends HomeSectionEntity>(input: {
  entities: T[];
  /** When the row last changed (Home's sort timestamp). */
  lastActivity: (entity: T) => unknown;
  /** A pinned entity's place among the viewer's pins; undefined if unpinned. */
  pinOrder: (entity: T) => number | undefined;
  /**
   * Whether a row is unread (something new happened since it was opened).
   * Unread rows lead Recents, newest first, as a phone's messages list.
   */
  isUnread?: (entity: T) => boolean;
  layout: HomeSectionsLayout;
  /** More rows can load from the server. */
  hasMore: boolean;
  now: Date;
}): SoupRow<T>[] {
  const { layout } = input;
  // An empty Home keeps its empty state rather than two bare headers.
  if (input.entities.length === 0) return [];
  const pinned: { entity: T; order: number }[] = [];
  const unpinned: T[] = [];
  for (const entity of input.entities) {
    const order = input.pinOrder(entity);
    if (order === undefined) unpinned.push(entity);
    else pinned.push({ entity, order });
  }
  pinned.sort((a, b) => a.order - b.order);
  const sorted = sortRecents(unpinned, layout.sortBy, input.lastActivity);
  const isUnread = input.isUnread ?? (() => false);
  const recents = unreadFirst(
    sorted,
    isUnread,
    (entity) => homeTimestamp(input.lastActivity(entity)) ?? -Infinity
  );
  const open = (id: HomeSectionId) => !layout.collapsed.includes(id);
  const rows: SoupRow<T>[] = [];

  if (pinned.length > 0) {
    rows.push(createSoupSectionHeaderRow('pinned', 'Pinned'));
    if (open('pinned')) {
      for (const { entity } of pinned) {
        rows.push(createSoupEntityRow(entity, { groupId: 'pinned' }));
      }
    }
  }

  rows.push(createSoupSectionHeaderRow('recents', 'Recents'));
  if (!open('recents')) return rows;

  const shown = layout.expanded
    ? recents
    : recents.slice(0, HOME_RECENTS_LIMIT);
  if (layout.groupBy === 'date') {
    // Unread rows stay on top, above the date groups.
    const leading = shown.filter(isUnread);
    for (const entity of leading) {
      rows.push(createSoupEntityRow(entity, { groupId: 'recents' }));
    }
    const buckets = new Map<string, { label: string; entities: T[] }>();
    for (const entity of shown) {
      if (leading.includes(entity)) continue;
      const bucket = homeDateBucket(input.lastActivity(entity), input.now);
      const group = buckets.get(bucket.key) ?? {
        label: bucket.label,
        entities: [],
      };
      group.entities.push(entity);
      buckets.set(bucket.key, group);
    }
    const ordered = [...buckets.entries()].sort(
      ([a], [b]) => homeDateBucketRank(a) - homeDateBucketRank(b)
    );
    for (const [key, group] of ordered) {
      rows.push(createSoupGroupHeaderRow({ id: key, label: group.label }));
      for (const entity of group.entities) {
        rows.push(createSoupEntityRow(entity, { groupId: 'recents' }));
      }
    }
  } else {
    for (const entity of shown) {
      rows.push(createSoupEntityRow(entity, { groupId: 'recents' }));
    }
  }

  const more =
    recents.length > shown.length || (!layout.expanded && input.hasMore);
  if (more) {
    rows.push(
      createSoupLoadMoreRow({ scopeId: HOME_VIEW_ALL_SCOPE, label: 'View all' })
    );
  }
  return rows;
}
