import { describe, expect, it } from 'vitest';
import {
  TASK_DUE_WINDOWS,
  taskCardDueLine,
  taskCardDuration,
  taskCardStatusPill,
  taskDueWindow,
  taskDueWindowClock,
  taskDueWindowRanges,
  taskListGroupBy,
} from './task-card-face';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// 2026-12-19 14:20 UTC; the viewer's day starts at 00:00 UTC.
const NOW = Date.UTC(2026, 11, 19, 14, 20);
const TODAY = new Date(Date.UTC(2026, 11, 19)).toISOString();
const CLOCK = taskDueWindowClock(NOW);
const at = (ms: number) => new Date(ms).toISOString();

/**
 * Must not break: a task shows under the window its due date is in. An
 * overdue task never lands under Later, a task due in 2 hours never under
 * 2-5 days, and the server ranges and the client mirror agree.
 */
describe('task due windows (must not break)', () => {
  const cases: [string, string | undefined, string][] = [
    ['due yesterday', at(NOW - DAY), 'overdue'],
    ['due last week', at(NOW - 7 * DAY), 'overdue'],
    ['whole day due today (midnight)', TODAY, 'next_24_hours'],
    ['due earlier today', at(NOW - 2 * HOUR), 'next_24_hours'],
    ['due in 2 hours', at(NOW + 2 * HOUR), 'next_24_hours'],
    ['due in 23h 59m', at(NOW + DAY - MINUTE), 'next_24_hours'],
    ['due in 25 hours', at(NOW + 25 * HOUR), 'next_2_5_days'],
    ['due in 4 days', at(NOW + 4 * DAY), 'next_2_5_days'],
    ['due in 6 days', at(NOW + 6 * DAY), 'later'],
    ['due next month', at(NOW + 40 * DAY), 'later'],
    ['no due date', undefined, 'no_due_date'],
    ['unreadable due date', 'not a date', 'no_due_date'],
  ];

  it.each(cases)('%s', (_name, due, window) => {
    expect(taskDueWindow(due, TODAY, CLOCK)).toBe(window);
  });

  it('server ranges put every case in the same window as the client', () => {
    const ranges = taskDueWindowRanges(TODAY, CLOCK);
    for (const [, due, window] of cases) {
      if (window === 'no_due_date') continue;
      const time = Date.parse(due as string);
      const hit = ranges.find(
        (range) =>
          (range.start === null || time >= Date.parse(range.start)) &&
          (range.end === null || time < Date.parse(range.end))
      );
      expect(hit?.key).toBe(window);
    }
  });

  it('ranges are in Fiverr order, touch end to start and never overlap', () => {
    const ranges = taskDueWindowRanges(TODAY, CLOCK);
    expect(ranges.map((range) => range.key)).toEqual(
      TASK_DUE_WINDOWS.map((window) => window.id).filter(
        (id) => id !== 'no_due_date'
      )
    );
    for (let index = 1; index < ranges.length; index++) {
      expect(ranges[index]?.start).toBe(ranges[index - 1]?.end);
    }
  });

  it('the clock rounds up, so nothing due inside 24 hours slips later', () => {
    expect(taskDueWindowClock(NOW)).toBe(Date.UTC(2026, 11, 19, 15));
    expect(taskDueWindowClock(Date.UTC(2026, 11, 19, 15))).toBe(
      Date.UTC(2026, 11, 19, 15)
    );
  });
});

describe('taskListGroupBy', () => {
  it('a list never groups by priority', () => {
    expect(taskListGroupBy('priority')).toBe('due_window');
  });
  it('keeps every other grouping', () => {
    for (const groupBy of ['none', 'status', 'due_date', 'due_window'] as const)
      expect(taskListGroupBy(groupBy)).toBe(groupBy);
  });
});

describe('taskCardDuration', () => {
  it('reads days and hours, hours and padded minutes, or minutes', () => {
    expect(taskCardDuration(3 * DAY + 4 * HOUR + 9 * MINUTE)).toBe('3d 4h');
    expect(taskCardDuration(16 * HOUR + 20 * MINUTE)).toBe('16h 20m');
    expect(taskCardDuration(22 * HOUR + 5 * MINUTE)).toBe('22h 05m');
    expect(taskCardDuration(12 * MINUTE)).toBe('12m');
    expect(taskCardDuration(-(3 * HOUR + 10 * MINUTE))).toBe('3h 10m');
  });
});

describe('taskCardDueLine', () => {
  it('counts down, counts up in red once late, and stops when closed', () => {
    expect(
      taskCardDueLine({
        status: 'in_progress',
        deadline: NOW + 16 * HOUR + 20 * MINUTE,
        now: NOW,
      })
    ).toEqual({ text: 'Due in 16h 20m', tone: 'normal' });
    expect(
      taskCardDueLine({
        status: 'not_started',
        deadline: NOW - (3 * HOUR + 10 * MINUTE),
        now: NOW,
      })
    ).toEqual({ text: 'Overdue by 3h 10m', tone: 'late' });
    expect(
      taskCardDueLine({ status: 'completed', deadline: NOW - DAY, now: NOW })
    ).toEqual({ text: 'Completed', tone: 'done' });
    expect(
      taskCardDueLine({ status: undefined, deadline: null, now: NOW })
    ).toEqual({ text: 'No due date', tone: 'muted' });
  });
});

describe('taskCardStatusPill', () => {
  it('names the status in caps, and OVERDUE for a late open task', () => {
    const pill = (status: Parameters<typeof taskCardStatusPill>[0]['status']) =>
      taskCardStatusPill({ status, deadline: NOW + HOUR, now: NOW }).label;
    expect(pill('not_started')).toBe('NOT STARTED');
    expect(pill(undefined)).toBe('NOT STARTED');
    expect(pill('in_progress')).toBe('IN PROGRESS');
    expect(pill('in_review')).toBe('IN REVIEW');
    expect(pill('completed')).toBe('COMPLETED');
    expect(
      taskCardStatusPill({
        status: 'in_progress',
        deadline: NOW - HOUR,
        now: NOW,
      })
    ).toEqual({ label: 'OVERDUE', tone: 'late' });
    expect(
      taskCardStatusPill({ status: 'completed', deadline: NOW - HOUR, now: NOW })
        .label
    ).toBe('COMPLETED');
  });
});
