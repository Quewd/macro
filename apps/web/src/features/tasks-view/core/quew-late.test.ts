import { describe, expect, it } from 'vitest';
import { keepLateTasks, quewTaskIsLate } from './quew-late';
import { quewFilterState } from './quew-scope';
import {
  createDateBucketBoundaries,
  taskDueDatePredicate,
  taskMatchesDueDate,
} from './task-due-date';

const zone = 'America/Chicago';
// 2026-12-22 15:00 in Chicago.
const now = Date.parse('2026-12-22T21:00:00Z');
const calendar = createDateBucketBoundaries(new Date(now), zone);
const late = (due: string, hasTime: boolean) =>
  quewTaskIsLate({ due, hasTime, now, timeZone: zone, today: calendar.today });

describe('Late on the quewd. page', () => {
  it('asks the server for a task that went late earlier today', () => {
    const nineThisMorning = '2026-12-22T15:00:00Z';
    const { dueDate } = quewFilterState({}, 'late');
    const predicate = taskDueDatePredicate(dueDate, calendar);
    expect(taskMatchesDueDate(nineThisMorning, predicate)).toBe(true);
    expect(late(nineThisMorning, true)).toBe(true);
  });

  it('leaves Overdue for every other view ending at the start of today', () => {
    const predicate = taskDueDatePredicate({ type: 'overdue' }, calendar);
    expect(predicate).toEqual({
      dateRange: { end: calendar.boundaries.today },
    });
    expect(taskMatchesDueDate('2026-12-22T15:00:00Z', predicate)).toBe(false);
  });

  it('is not late before its time, or on its whole day', () => {
    expect(late('2026-12-22T23:00:00Z', true)).toBe(false); // 17:00 today
    expect(late('2026-12-22T00:00:00.000Z', false)).toBe(false); // due today
    expect(late('2026-12-21T00:00:00.000Z', false)).toBe(true); // due yesterday
  });

  it('keeps only late tasks and drops groups left empty', () => {
    const groups = [
      { id: 'overdue', entities: ['a', 'b'], count: 2 },
      { id: 'next_24_hours', entities: ['c', 'd'], count: 2 },
    ];
    expect(keepLateTasks(groups, (task: string) => task !== 'd')).toEqual([
      { id: 'overdue', entities: ['a', 'b'], count: 2 },
      { id: 'next_24_hours', entities: ['c'], count: 1 },
    ]);
    expect(keepLateTasks(groups, (task: string) => task < 'c')).toEqual([
      { id: 'overdue', entities: ['a', 'b'], count: 2 },
    ]);
  });
});
