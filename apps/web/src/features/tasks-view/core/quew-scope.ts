/**
 * Legacy Quew's two tabs and its status filters, as task list facets.
 * Legacy (QuewPageClient + quew-presentation): Active is the open work, Past
 * is completed then canceled; the header says "N open tasks", the empty
 * Active tab points at Past.
 */
import type { FacetSelection } from '@app/features/soup';
import type {
  SoupEntityIdentity,
  SoupRow,
} from '@app/features/soup/collection/types';
import { t } from '@app/lib/i18n';
import type { TaskGroupBy } from '../types';
import type { TaskDueDateFilter } from './task-due-date';

export type QuewScope = 'active' | 'past';

/** Legacy's status filters (the ⋯ menu): Active plus one slice of it. */
export type QuewFilter = 'all' | 'late' | 'incomplete' | 'delivered';

export const QUEW_ACTIVE_STATUSES = [
  'in-progress',
  'in-review',
  'not-started',
] as const;
export const QUEW_PAST_STATUSES = ['canceled', 'completed'] as const;

const sameSet = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && right.every((id) => left.includes(id));

/** The tab a facet selection is, or undefined for a custom status choice. */
export function quewScopeOf(facets: FacetSelection): QuewScope | undefined {
  const status = facets.status ?? [];
  if (sameSet(status, QUEW_ACTIVE_STATUSES)) return 'active';
  if (sameSet(status, QUEW_PAST_STATUSES)) return 'past';
  return undefined;
}

/** The facets for a tab; every other facet (assignee, tag) is kept. */
export function withQuewScope(
  facets: FacetSelection,
  scope: QuewScope
): FacetSelection {
  return {
    ...facets,
    status: [
      ...(scope === 'active' ? QUEW_ACTIVE_STATUSES : QUEW_PAST_STATUSES),
    ],
  };
}

/** Which legacy filter the current status facet and due filter are. */
export function quewFilterOf(
  facets: FacetSelection,
  dueDate: TaskDueDateFilter | undefined
): QuewFilter | undefined {
  const status = facets.status ?? [];
  if (sameSet(status, ['in-review'])) return dueDate ? undefined : 'delivered';
  if (!sameSet(status, ['in-progress', 'not-started'])) {
    return quewScopeOf(facets) === 'active' && !dueDate ? 'all' : undefined;
  }
  if (dueDate?.type === 'overdue') return 'late';
  if (dueDate?.type === 'no_due_date') return 'incomplete';
  return undefined;
}

/** Facets and due filter for a legacy filter. Late and Incomplete leave out delivered work. */
export function quewFilterState(
  facets: FacetSelection,
  filter: QuewFilter
): { facets: FacetSelection; dueDate: TaskDueDateFilter | undefined } {
  if (filter === 'all')
    return { facets: withQuewScope(facets, 'active'), dueDate: undefined };
  if (filter === 'delivered')
    return { facets: { ...facets, status: ['in-review'] }, dueDate: undefined };
  return {
    facets: { ...facets, status: ['in-progress', 'not-started'] },
    dueDate: { type: filter === 'late' ? 'overdue' : 'no_due_date' },
  };
}

/** Legacy's header meta: "3 open tasks", "1 open task". */
export function quewOpenCountLabel(count: number): string {
  return t('tasks.quewOpenCount', { count });
}

/** Legacy's empty list text for the tab or filter shown. */
export function quewEmptyText(input: {
  scope: QuewScope | undefined;
  filter: QuewFilter | undefined;
  searching: boolean;
  query?: string;
}): string {
  if (input.searching)
    return t('tasks.quewNoSearchMatch', { query: input.query ?? '' });
  if (input.scope === 'past') return t('tasks.quewNoPast');
  if (input.scope === 'active' && input.filter === 'all')
    return t('tasks.quewNoOpen');
  return t('tasks.quewNoMatch');
}

/** Groupings where one task can sit in several groups. */
const MULTI_GROUPS: readonly TaskGroupBy[] = ['assignee'];

/**
 * The open-task count for legacy's heading. A single-valued grouping's
 * headers carry each group's full total; otherwise (no grouping, or a task
 * in several groups) the distinct tasks listed are counted.
 */
export function quewOpenCount(
  rows: readonly SoupRow<SoupEntityIdentity>[],
  groupBy: TaskGroupBy
): number {
  const headers = rows.filter((row) => row.kind === 'group-header');
  if (headers.length > 0 && !MULTI_GROUPS.includes(groupBy)) {
    return headers.reduce((total, row) => total + (row.count ?? 0), 0);
  }
  const ids = new Set<string>();
  for (const row of rows) if (row.kind === 'entity') ids.add(row.entity.id);
  return ids.size;
}
