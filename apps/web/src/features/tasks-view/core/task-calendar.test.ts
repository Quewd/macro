import { describe, expect, it } from 'vitest';
import {
  addDaysToKey,
  dayKeyInZone,
  limitDayTasks,
  periodDays,
  periodTitle,
  placeTasksByDay,
  shiftAnchor,
  taskDueDayKey,
} from './task-calendar';

const WHOLE_DAY = '2026-03-01T00:00:00.000Z';

describe('taskDueDayKey', () => {
  it.each([
    'America/Los_Angeles',
    'America/New_York',
    'UTC',
    'Europe/Berlin',
    'Pacific/Auckland',
    'Pacific/Kiritimati',
  ])('keeps a date-only due date on its day in %s', (zone) => {
    expect(taskDueDayKey(WHOLE_DAY, false, zone, true)).toBe('2026-03-01');
  });

  it('places a timed due date on the day it falls on in the viewer zone', () => {
    const instant = '2026-03-01T03:30:00.000Z';
    expect(taskDueDayKey(instant, true, 'America/Los_Angeles', true)).toBe(
      '2026-02-28'
    );
    expect(taskDueDayKey(instant, true, 'UTC', true)).toBe('2026-03-01');
    expect(taskDueDayKey(instant, true, 'Pacific/Auckland', true)).toBe(
      '2026-03-01'
    );
  });

  it('reads a timed due date at exactly UTC midnight as that instant, not a whole day', () => {
    expect(taskDueDayKey(WHOLE_DAY, true, 'America/Los_Angeles', true)).toBe(
      '2026-02-28'
    );
  });

  it('places an instant by the viewer zone when whole days are off', () => {
    // Local midnight in Los Angeles, stored as an instant.
    const instant = '2026-03-01T08:00:00.000Z';
    expect(taskDueDayKey(instant, false, 'America/Los_Angeles', false)).toBe(
      '2026-03-01'
    );
  });

  it('puts the last second of a month and the first of the next on their own days', () => {
    expect(
      taskDueDayKey(
        '2026-03-01T06:59:59.000Z',
        true,
        'America/Los_Angeles',
        true
      )
    ).toBe('2026-02-28');
    expect(
      taskDueDayKey(
        '2026-03-01T08:00:00.000Z',
        true,
        'America/Los_Angeles',
        true
      )
    ).toBe('2026-03-01');
  });

  it('answers none for a missing or unreadable value', () => {
    expect(taskDueDayKey(undefined, false, 'UTC', true)).toBeUndefined();
    expect(taskDueDayKey('not a date', true, 'UTC', true)).toBeUndefined();
  });
});

describe('dayKeyInZone', () => {
  it('names today by the viewer zone, not UTC', () => {
    const now = new Date('2026-03-01T07:30:00.000Z');
    expect(dayKeyInZone(now, 'America/Los_Angeles')).toBe('2026-02-28');
    expect(dayKeyInZone(now, 'Pacific/Auckland')).toBe('2026-03-01');
  });
});

describe('addDaysToKey', () => {
  it('moves by whole days over daylight-saving changes and year ends', () => {
    expect(addDaysToKey('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDaysToKey('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToKey('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysToKey('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('periodDays', () => {
  it('shows exactly four weeks for a February that fills them (Sunday start)', () => {
    const { days, weeks } = periodDays('2026-02-14', 'month', 0);
    expect(weeks).toHaveLength(4);
    expect(days[0]).toBe('2026-02-01');
    expect(days[27]).toBe('2026-02-28');
  });

  it('adds the neighbouring months days on a Monday start', () => {
    const { days, weeks } = periodDays('2026-02-14', 'month', 1);
    expect(weeks).toHaveLength(5);
    expect(days[0]).toBe('2026-01-26');
    expect(days[34]).toBe('2026-03-01');
  });

  it('crosses the year end', () => {
    const { days } = periodDays('2026-12-10', 'month', 0);
    expect(days[0]).toBe('2026-11-29');
    expect(days.at(-1)).toBe('2027-01-02');
  });

  it('includes a leap day', () => {
    const { days } = periodDays('2028-02-10', 'month', 0);
    expect(days).toContain('2028-02-29');
  });

  it('returns the seven days of the anchors week', () => {
    const sunday = periodDays('2026-03-04', 'week', 0);
    expect(sunday.days).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
    ]);
    const monday = periodDays('2026-03-01', 'week', 1);
    expect(monday.days[0]).toBe('2026-02-23');
    expect(monday.days[6]).toBe('2026-03-01');
  });

  it('keeps a week whole across the daylight-saving change', () => {
    const { days } = periodDays('2026-03-08', 'week', 0);
    expect(days[0]).toBe('2026-03-08');
    expect(days).toHaveLength(7);
    expect(new Set(days).size).toBe(7);
  });
});

describe('shiftAnchor', () => {
  it('moves a month, clamping to the shorter month', () => {
    expect(shiftAnchor('2026-01-31', 'month', 1)).toBe('2026-02-28');
    expect(shiftAnchor('2026-03-31', 'month', -1)).toBe('2026-02-28');
    expect(shiftAnchor('2028-01-31', 'month', 1)).toBe('2028-02-29');
    expect(shiftAnchor('2026-12-15', 'month', 1)).toBe('2027-01-15');
    expect(shiftAnchor('2026-01-15', 'month', -1)).toBe('2025-12-15');
  });

  it('moves a week', () => {
    expect(shiftAnchor('2026-03-01', 'week', 1)).toBe('2026-03-08');
    expect(shiftAnchor('2026-03-01', 'week', -1)).toBe('2026-02-22');
  });
});

describe('periodTitle', () => {
  it('names the month, or the span of the week', () => {
    const title = (...args: Parameters<typeof periodTitle>) =>
      periodTitle(...args).replace(/[\u2009\u202f]/g, ' ');
    expect(title('2026-03-14', 'month', 0, 'en-US')).toBe('March 2026');
    expect(title('2026-03-04', 'week', 0, 'en-US')).toBe('Mar 1 – 7, 2026');
    expect(title('2026-03-31', 'week', 0, 'en-US')).toBe(
      'Mar 29 – Apr 4, 2026'
    );
    expect(title('2026-12-30', 'week', 0, 'en-US')).toBe(
      'Dec 27, 2026 – Jan 2, 2027'
    );
  });
});

describe('placeTasksByDay', () => {
  const task = (id: string, dayKey?: string, due?: number) => ({
    id,
    title: id,
    dayKey,
    due,
  });

  it('groups tasks by due day and keeps the undated ones apart', () => {
    const placed = placeTasksByDay([
      task('a', '2026-03-01'),
      task('b', '2026-03-01'),
      task('c', '2026-03-02'),
      task('d'),
    ]);
    expect(placed.byDay.get('2026-03-01')?.map((t) => t.id)).toEqual([
      'a',
      'b',
    ]);
    expect(placed.byDay.get('2026-03-02')?.map((t) => t.id)).toEqual(['c']);
    expect(placed.undated.map((t) => t.id)).toEqual(['d']);
  });

  it('orders a day by due moment, then title', () => {
    const placed = placeTasksByDay([
      task('late', '2026-03-01', 20),
      task('b-title', '2026-03-01', 10),
      task('a-title', '2026-03-01', 10),
    ]);
    expect(placed.byDay.get('2026-03-01')?.map((t) => t.id)).toEqual([
      'a-title',
      'b-title',
      'late',
    ]);
  });
});

describe('limitDayTasks', () => {
  it('shows the first tasks and counts the rest', () => {
    const tasks = Array.from({ length: 7 }, (_, index) => ({
      id: `t${index}`,
    }));
    expect(limitDayTasks(tasks, 3)).toEqual({
      shown: tasks.slice(0, 3),
      hidden: 4,
    });
    expect(limitDayTasks(tasks.slice(0, 3), 3)).toEqual({
      shown: tasks.slice(0, 3),
      hidden: 0,
    });
  });

  it('shows all of them when a day is expanded', () => {
    const tasks = Array.from({ length: 7 }, (_, index) => ({
      id: `t${index}`,
    }));
    expect(limitDayTasks(tasks, Number.POSITIVE_INFINITY).hidden).toBe(0);
  });
});
