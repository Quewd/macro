import { describe, expect, it } from 'vitest';
import {
  moveLateTasksToOverdue,
  TASK_DUE_WINDOWS,
  quewCardClockFace,
  TASK_WAITING_ON_REQUIREMENTS,
  taskCanBeLate,
  taskCardDateText,
  taskCardDueLine,
  taskCardDuration,
  taskCardStatusPill,
  taskClock,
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

describe('moveLateTasksToOverdue (must not break)', () => {
  type Row = { id: string; due: number; timed: boolean };
  const isLate = (row: Row) => row.timed && row.due <= NOW;
  const group = (id: string, entities: Row[], count = entities.length) => ({
    id,
    label: id,
    entities,
    count,
  });
  const empty = () => group('overdue', []);
  it('a timed task whose due time passed shows under Overdue, never next 24 hours', () => {
    const morning = { id: 'morning', due: NOW - 3 * HOUR, timed: true };
    const wholeDay = { id: 'whole-day', due: Date.parse(TODAY), timed: false };
    const soon = { id: 'soon', due: NOW + 2 * HOUR, timed: true };
    const old = { id: 'old', due: NOW - 2 * DAY, timed: true };
    const groups = moveLateTasksToOverdue(
      [
        group('overdue', [old]),
        group('next_24_hours', [morning, wholeDay, soon]),
        group('later', []),
      ],
      isLate,
      empty
    );
    expect(
      groups.map((item) => [
        item.id,
        item.entities.map((row) => row.id),
        item.count,
      ])
    ).toEqual([
      ['overdue', ['old', 'morning'], 2],
      ['next_24_hours', ['whole-day', 'soon'], 2],
      ['later', [], 0],
    ]);
  });
  it('creates Overdue first and drops an emptied next 24 hours group', () => {
    const morning = { id: 'morning', due: NOW - HOUR, timed: true };
    const groups = moveLateTasksToOverdue(
      [group('next_24_hours', [morning]), group('later', [])],
      isLate,
      empty
    );
    expect(groups.map((item) => item.id)).toEqual(['overdue', 'later']);
    expect(groups[0]?.entities).toEqual([morning]);
  });
  it('leaves the groups alone when nothing is late', () => {
    const groups = [
      group('next_24_hours', [{ id: 'soon', due: NOW + HOUR, timed: true }]),
    ];
    expect(moveLateTasksToOverdue(groups, isLate, empty)).toBe(groups);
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
  const line = (
    status: Parameters<typeof taskCardDueLine>[0]['status'],
    deadline: number | null
  ) => taskCardDueLine({ status, deadline, now: NOW });
  it('counts down, counts up in red once late, and stops when closed', () => {
    expect(line('in_progress', NOW + 16 * HOUR + 20 * MINUTE)).toEqual({
      text: 'Due in 16h 20m',
      tone: 'normal',
    });
    expect(line('not_started', NOW - (27 * HOUR + 10 * MINUTE))).toEqual({
      text: 'Overdue by 1d 3h',
      tone: 'late',
    });
    expect(line('not_started', NOW - (3 * HOUR + 10 * MINUTE))).toEqual({
      text: 'Overdue by 3h 10m',
      tone: 'late',
    });
    expect(line('in_review', NOW - DAY)).toEqual({
      text: 'In review',
      tone: 'muted',
    });
    expect(line('completed', NOW - DAY)).toEqual({
      text: 'Completed',
      tone: 'done',
    });
    expect(line(undefined, null)).toEqual({
      text: 'No due date',
      tone: 'muted',
    });
  });
});

describe('taskCardStatusPill', () => {
  const pill = (
    status: Parameters<typeof taskCardStatusPill>[0]['status'],
    deadline: number | null = NOW + HOUR
  ) => taskCardStatusPill({ status, deadline, now: NOW }).label;
  it('names the status in caps', () => {
    expect(pill('not_started')).toBe('NOT STARTED');
    expect(pill(undefined)).toBe('NOT STARTED');
    expect(pill('in_progress')).toBe('IN PROGRESS');
    expect(pill('in_review')).toBe('IN REVIEW');
    expect(pill('completed', NOW - HOUR)).toBe('COMPLETED');
  });
  it('reads OVERDUE once the deadline has passed, as the task moves to Overdue', () => {
    expect(pill('in_progress', NOW - DAY)).toBe('OVERDUE');
    expect(pill('in_progress', NOW - 3 * HOUR)).toBe('OVERDUE');
    expect(pill('in_progress', NOW + HOUR)).toBe('IN PROGRESS');
  });
});

describe('taskClock (legacy Quew clock)', () => {
  const clock = (
    status: Parameters<typeof taskClock>[0]['status'],
    deadline: number | null
  ) => taskClock({ status, deadline, now: NOW });
  it('counts down as DD:HH:MM:SS with day, hour, minute and second boxes', () => {
    const c = clock(
      'in_progress',
      NOW + 2 * DAY + 3 * HOUR + 4 * MINUTE + 5000
    );
    expect(c.state).toBe('running');
    expect(c.text).toBe('02:03:04:05');
    if (c.state !== 'running') throw new Error('running');
    expect(c.units.map((u) => u.unit)).toEqual([
      'Days',
      'Hours',
      'Minutes',
      'Seconds',
    ]);
    expect(c.label).toBe('Time left');
    expect(c.urgent).toBe(false);
  });
  it('turns urgent from 12 hours out, as legacy did', () => {
    const c = clock('not_started', NOW + 12 * HOUR);
    expect(c.state === 'running' && c.urgent).toBe(true);
    const far = clock('not_started', NOW + 12 * HOUR + 1000);
    expect(far.state === 'running' && far.urgent).toBe(false);
  });
  it('counts up with a + once late', () => {
    const c = clock('in_progress', NOW - (3 * HOUR + 10 * MINUTE));
    expect(c.state).toBe('late');
    expect(c.text).toBe('+00:03:10:00');
    expect(c.state === 'late' && c.label).toBe('Late by');
    expect(clock('in_progress', NOW).state).toBe('late');
  });
  it('stops for in review, complete and canceled; no due date shows a word', () => {
    expect(clock('in_review', NOW - DAY)).toEqual({
      state: 'stopped',
      text: 'In review',
      tone: 'muted',
    });
    expect(clock('completed', NOW - DAY)).toEqual({
      state: 'stopped',
      text: 'Complete',
      tone: 'done',
    });
    expect(clock('canceled', NOW + DAY).text).toBe('Canceled');
  });
});

// Must not break (Eric 2026-12-21): a plain task with no order and no due
// date never claims it waits on order requirements; only a task whose order
// is missing its requirements does; a dated task keeps its ticking clock.
describe('no due date: waiting on order requirements only for an order', () => {
  it('a plain undated task shows no clock and no waiting words', () => {
    for (const status of ['not_started', 'in_progress', undefined] as const) {
      const c = taskClock({ status, deadline: null, now: NOW });
      expect(c.state).toBe('none');
      expect(c.text).toBe('');
    }
    expect(
      taskClock({
        status: 'not_started',
        deadline: null,
        now: NOW,
        awaitingRequirements: false,
      }).state
    ).toBe('none');
  });
  it('an undated task whose order is missing requirements waits on them', () => {
    expect(
      taskClock({
        status: 'not_started',
        deadline: null,
        now: NOW,
        awaitingRequirements: true,
      })
    ).toEqual({
      state: 'waiting',
      text: TASK_WAITING_ON_REQUIREMENTS,
      tone: 'muted',
    });
    expect(TASK_WAITING_ON_REQUIREMENTS).toBe('Waiting on order requirements');
  });
  it('a dated task keeps its ticking clock, order or not', () => {
    for (const awaitingRequirements of [false, true, undefined]) {
      const c = taskClock({
        status: 'in_progress',
        deadline: NOW + DAY,
        now: NOW,
        awaitingRequirements,
      });
      expect(c.state).toBe('running');
    }
  });
  it('the list card: countdown, closed word, waiting only for an order, else nothing', () => {
    const face = (
      over: Partial<Parameters<typeof quewCardClockFace>[0]>
    ) =>
      quewCardClockFace({
        closed: false,
        hasCountdown: false,
        awaitingRequirements: false,
        ...over,
      });
    expect(face({})).toBe('none');
    expect(face({ awaitingRequirements: true })).toBe('waiting');
    expect(face({ hasCountdown: true })).toBe('countdown');
    expect(face({ hasCountdown: true, awaitingRequirements: true })).toBe(
      'countdown'
    );
    expect(face({ closed: true, awaitingRequirements: true })).toBe('closed');
  });
  it('only owed work can be late (legacy isQuewLate)', () => {
    expect(taskCanBeLate('not_started')).toBe(true);
    expect(taskCanBeLate('in_progress')).toBe(true);
    expect(taskCanBeLate(undefined)).toBe(true);
    expect(taskCanBeLate('in_review')).toBe(false);
    expect(taskCanBeLate('completed')).toBe(false);
    expect(taskCanBeLate('canceled')).toBe(false);
  });
});

describe('taskCardDateText', () => {
  it('reads "Dec 19 at 3:00 PM", or the day alone for a whole-day task', () => {
    const at3 = Date.UTC(2026, 11, 19, 15, 0);
    expect(taskCardDateText(at3, true, 'UTC')).toBe('Dec 19 at 3:00 PM');
    expect(taskCardDateText(at3, true, 'America/Chicago')).toBe(
      'Dec 19 at 9:00 AM'
    );
    const endOfDay = Date.UTC(2026, 11, 19, 23, 59, 59, 999);
    expect(taskCardDateText(endOfDay, false, 'UTC')).toBe('Dec 19');
    expect(taskCardDateText(null, false, 'UTC')).toBe('No due date');
  });
});
