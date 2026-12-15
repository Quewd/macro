import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';
import { isStoredDay } from '../../database/core/cell-date-range';

/**
 * Where tasks sit on the Calendar layout. A day is a `yyyy-MM-dd` key, so a
 * day never shifts with the machine's zone or a daylight-saving change: the
 * only zone work is turning an instant into the viewer's day, once.
 */
export type TaskCalendarPeriod = 'month' | 'week';
export type TaskCalendarWeekStart = 0 | 1;

const DAY_MS = 86_400_000;

function keyToUtc(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

function utcToKey(ms: number): string {
  const date = new Date(ms);
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${month}-${day}`;
}

/** The viewer's day for an instant in their zone. */
export function dayKeyInZone(instant: Date | number, timeZone: string): string {
  return format(
    new TZDate(instant instanceof Date ? instant.getTime() : instant, timeZone),
    'yyyy-MM-dd'
  );
}

/**
 * The day a due date is placed on. With whole days on, a date without a time
 * is stored as its calendar day at 00:00 UTC and names that day in every zone.
 * A timed date, and every date with whole days off, is an instant, placed on
 * the day it falls on in the viewer's zone. Missing or unreadable: none.
 */
export function taskDueDayKey(
  value: string | undefined,
  hasTime: boolean | undefined,
  timeZone: string,
  wholeDays: boolean
): string | undefined {
  if (!value) return undefined;
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return undefined;
  if (wholeDays && !hasTime && isStoredDay(value)) return value.slice(0, 10);
  return dayKeyInZone(instant, timeZone);
}

export function addDaysToKey(key: string, days: number): string {
  return utcToKey(keyToUtc(key) + days * DAY_MS);
}

function weekdayOf(key: string): number {
  return new Date(keyToUtc(key)).getUTCDay();
}

function startOfWeekKey(key: string, weekStartsOn: TaskCalendarWeekStart) {
  return addDaysToKey(key, -((weekdayOf(key) - weekStartsOn + 7) % 7));
}

function monthStartKey(key: string): string {
  return `${key.slice(0, 7)}-01`;
}

function daysInMonth(key: string): number {
  const [year, month] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The days a period shows, and the same days as week rows. A month fills
 * whole weeks, with the neighbouring months' days at its edges; no extra
 * empty week is added.
 */
export function periodDays(
  anchor: string,
  period: TaskCalendarPeriod,
  weekStartsOn: TaskCalendarWeekStart
): { days: string[]; weeks: string[][] } {
  const first =
    period === 'week'
      ? startOfWeekKey(anchor, weekStartsOn)
      : startOfWeekKey(monthStartKey(anchor), weekStartsOn);
  const last =
    period === 'week'
      ? addDaysToKey(first, 6)
      : startOfWeekKey(
          addDaysToKey(monthStartKey(anchor), daysInMonth(anchor) - 1),
          weekStartsOn
        );
  const count = Math.round((keyToUtc(last) - keyToUtc(first)) / DAY_MS) + 7;
  const days = Array.from({ length: period === 'week' ? 7 : count }, (_, i) =>
    addDaysToKey(first, i)
  );
  const weeks: string[][] = [];
  for (let index = 0; index < days.length; index += 7) {
    weeks.push(days.slice(index, index + 7));
  }
  return { days, weeks };
}

/** One period earlier or later; a month keeps the day, clamped to the shorter month. */
export function shiftAnchor(
  anchor: string,
  period: TaskCalendarPeriod,
  delta: number
): string {
  if (period === 'week') return addDaysToKey(anchor, delta * 7);
  const [year, month, day] = anchor.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + delta, 1));
  const monthKey = utcToKey(target.getTime());
  return `${monthKey.slice(0, 8)}${String(
    Math.min(day, daysInMonth(monthKey))
  ).padStart(2, '0')}`;
}

/** The heading: the month, or the span of the week. */
export function periodTitle(
  anchor: string,
  period: TaskCalendarPeriod,
  weekStartsOn: TaskCalendarWeekStart,
  locale?: string
): string {
  if (period === 'month') {
    return new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(keyToUtc(anchor));
  }
  const { days } = periodDays(anchor, 'week', weekStartsOn);
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).formatRange(keyToUtc(days[0]), keyToUtc(days[6]));
}

export type PlaceableTask = {
  id: string;
  title: string;
  /** The day it is due, or none. */
  dayKey?: string;
  /** The due instant, to order a day. */
  due?: number;
};

const compareWithinDay = (left: PlaceableTask, right: PlaceableTask) =>
  (left.due ?? 0) - (right.due ?? 0) ||
  left.title.localeCompare(right.title) ||
  left.id.localeCompare(right.id);

/** Tasks by due day, each day ordered; tasks with no due date apart. */
export function placeTasksByDay<T extends PlaceableTask>(
  tasks: readonly T[]
): { byDay: Map<string, T[]>; undated: T[] } {
  const byDay = new Map<string, T[]>();
  const undated: T[] = [];
  for (const task of tasks) {
    if (!task.dayKey) {
      undated.push(task);
      continue;
    }
    const day = byDay.get(task.dayKey);
    if (day) day.push(task);
    else byDay.set(task.dayKey, [task]);
  }
  for (const day of byDay.values()) day.sort(compareWithinDay);
  undated.sort(compareWithinDay);
  return { byDay, undated };
}

/** The first `max` tasks of a day and how many stay out of sight. */
export function limitDayTasks<T>(
  tasks: readonly T[],
  max: number
): { shown: T[]; hidden: number } {
  const shown = tasks.slice(0, max);
  return { shown, hidden: tasks.length - shown.length };
}
