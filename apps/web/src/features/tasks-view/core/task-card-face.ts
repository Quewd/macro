/**
 * The task list's due windows and what a task card says, from values the row
 * already has. Plain date maths with no imports, so the windows a task falls
 * into can be checked on their own.
 *
 * Windows (the Fiverr "Manage orders" order): Overdue, Due in the next 24
 * hours, Due in the next 2-5 days, Later, No due date.
 * - Overdue is calendar based, like the due-date filter: before the start of
 *   today, so a whole-day task due today is never overdue.
 * - The other windows count from the window clock: the current time rounded
 *   up to the hour, so a task due within 24 hours of now is never pushed to
 *   a later window, and the query only changes once an hour.
 */

import type { TaskGroupBy } from '../types';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const TASK_DUE_WINDOWS = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'next_24_hours', label: 'Due in the next 24 hours' },
  { id: 'next_2_5_days', label: 'Due in the next 2\u20135 days' },
  { id: 'later', label: 'Later' },
  { id: 'no_due_date', label: 'No due date' },
] as const;

export type TaskDueWindow = (typeof TASK_DUE_WINDOWS)[number]['id'];

export type TaskDueWindowRange = {
  key: Exclude<TaskDueWindow, 'no_due_date'>;
  start: string | null;
  end: string | null;
};

/** The window clock: `now` rounded up to the next whole hour. */
export function taskDueWindowClock(now: number): number {
  return Math.ceil(now / HOUR_MS) * HOUR_MS;
}

function windowEdges(todayStart: string, clock: number) {
  const today = Date.parse(todayStart);
  const in24Hours = Math.max(today, clock + DAY_MS);
  const in5Days = Math.max(in24Hours, clock + 5 * DAY_MS);
  return { today, in24Hours, in5Days };
}

/** The server's date ranges for the due windows, in window order. */
export function taskDueWindowRanges(
  todayStart: string,
  clock: number
): TaskDueWindowRange[] {
  const edge = windowEdges(todayStart, clock);
  const iso = (ms: number) => new Date(ms).toISOString();
  return [
    { key: 'overdue', start: null, end: iso(edge.today) },
    { key: 'next_24_hours', start: iso(edge.today), end: iso(edge.in24Hours) },
    {
      key: 'next_2_5_days',
      start: iso(edge.in24Hours),
      end: iso(edge.in5Days),
    },
    { key: 'later', start: iso(edge.in5Days), end: null },
  ];
}

/** The window a due date falls in; the same edges as the server ranges. */
export function taskDueWindow(
  due: string | undefined,
  todayStart: string,
  clock: number
): TaskDueWindow {
  const at = due ? Date.parse(due) : Number.NaN;
  if (!Number.isFinite(at)) return 'no_due_date';
  const edge = windowEdges(todayStart, clock);
  if (at < edge.today) return 'overdue';
  if (at < edge.in24Hours) return 'next_24_hours';
  if (at < edge.in5Days) return 'next_2_5_days';
  return 'later';
}

export type TaskDueWindowGroup<T> = {
  id: string;
  label: string;
  entities: T[];
  count?: number;
};

/**
 * Moves tasks whose due time has passed out of "Due in the next 24 hours"
 * into Overdue, after the groups load. The server buckets by the stored
 * instant and cannot tell a timed task from a whole-day task due today, so
 * this runs on the client; `isLate` is true only for timed tasks whose due
 * time is at or before now. Overdue stays first; an emptied next 24 hours
 * group with nothing more to load is dropped.
 */
export function moveLateTasksToOverdue<T, G extends TaskDueWindowGroup<T>>(
  groups: G[],
  isLate: (task: T) => boolean,
  emptyOverdue: () => G
): G[] {
  const next = groups.find((group) => group.id === 'next_24_hours');
  if (!next) return groups;
  const late = next.entities.filter(isLate);
  if (late.length === 0) return groups;
  const overdue =
    groups.find((group) => group.id === 'overdue') ?? emptyOverdue();
  const shift = (count: number | undefined, by: number) =>
    count === undefined ? undefined : Math.max(0, count + by);
  const movedOverdue: G = {
    ...overdue,
    entities: [...overdue.entities, ...late],
    count: shift(overdue.count, late.length),
  };
  const movedNext: G = {
    ...next,
    entities: next.entities.filter((task) => !isLate(task)),
    count: shift(next.count, -late.length),
  };
  const keepNext = movedNext.entities.length > 0 || (movedNext.count ?? 0) > 0;
  const rest = groups.flatMap((group) => {
    if (group.id === 'overdue') return [];
    if (group === next) return keepNext ? [movedNext] : [];
    return [group];
  });
  return [movedOverdue, ...rest];
}

export function taskDueWindowLabel(key: string): string | undefined {
  return TASK_DUE_WINDOWS.find((window) => window.id === key)?.label;
}

/**
 * The grouping a task list runs with. Lists never group by priority (Eric
 * 2026-12-19: "High Medium Low We don't need that"): a saved Priority
 * grouping opens as due windows.
 */
export function taskListGroupBy(groupBy: TaskGroupBy): TaskGroupBy {
  return groupBy === 'priority' ? 'due_window' : groupBy;
}

export type TaskCardStatus =
  | 'not_started'
  | 'in_progress'
  | 'in_review'
  | 'completed'
  | 'canceled';

/** "3d 4h", "16h 20m", "22h 05m", "12m". */
export function taskCardDuration(ms: number): string {
  const value = Math.max(0, Math.abs(ms));
  const days = Math.floor(value / DAY_MS);
  const hours = Math.floor((value % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((value % HOUR_MS) / MINUTE_MS);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  return `${minutes}m`;
}

export type TaskCardDueLine = {
  text: string;
  tone: 'late' | 'normal' | 'done' | 'muted';
};

/**
 * The card's bold bottom line: the countdown, or why there is none. Once the
 * deadline passes the task is late (red, OVERDUE) and sits under Overdue
 * (`moveLateTasksToOverdue`). In review stops the clock.
 */
export function taskCardDueLine(input: {
  status: TaskCardStatus | undefined;
  /** The instant the task is due by, in milliseconds. */
  deadline: number | null;
  now: number;
  /** Local midnight today, in milliseconds: where Overdue ends. */
  todayStart: number;
  /**
   * A due date without a time: count in days, as its window does, so a
   * task due in 5 days never reads "Due in 5d 9h" under 2–5 days.
   */
  wholeDay?: boolean;
}): TaskCardDueLine {
  if (input.status === 'completed') return { text: 'Completed', tone: 'done' };
  if (input.status === 'canceled') return { text: 'Canceled', tone: 'muted' };
  if (input.status === 'in_review') return { text: 'In review', tone: 'muted' };
  if (input.deadline === null || !Number.isFinite(input.deadline))
    return { text: 'No due date', tone: 'muted' };
  const left = input.deadline - input.now;
  if (input.wholeDay) return wholeDayLine(input.deadline, input.todayStart);
  if (left <= 0)
    return { text: `Overdue by ${taskCardDuration(left)}`, tone: 'late' };
  return { text: `Due in ${taskCardDuration(left)}`, tone: 'normal' };
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** Day words for a task due by the end of a day. */
function wholeDayLine(deadline: number, todayStart: number): TaskCardDueLine {
  if (deadline < todayStart) {
    const late = Math.ceil((todayStart - deadline) / DAY_MS);
    return { text: `Overdue by ${plural(late, 'day')}`, tone: 'late' };
  }
  const days = Math.floor((deadline - todayStart) / DAY_MS);
  if (days === 0) return { text: 'Due today', tone: 'normal' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'normal' };
  return { text: `Due in ${plural(days, 'day')}`, tone: 'normal' };
}

export type TaskCardPill = {
  label: string;
  tone: 'late' | 'progress' | 'review' | 'done' | 'muted';
};

/** The caps status pill: OVERDUE once the deadline has passed. */
export function taskCardStatusPill(input: {
  status: TaskCardStatus | undefined;
  deadline: number | null;
  now: number;
}): TaskCardPill {
  if (input.status === 'completed') return { label: 'COMPLETED', tone: 'done' };
  if (input.status === 'canceled') return { label: 'CANCELED', tone: 'muted' };
  if (input.status === 'in_review')
    return { label: 'IN REVIEW', tone: 'review' };
  if (input.deadline !== null && input.deadline <= input.now)
    return { label: 'OVERDUE', tone: 'late' };
  if (input.status === 'in_progress')
    return { label: 'IN PROGRESS', tone: 'progress' };
  return { label: 'NOT STARTED', tone: 'muted' };
}
