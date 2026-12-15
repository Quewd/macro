import { SYSTEM_PROPERTY_IDS } from '@property/identifiers';
import { describe, expect, it } from 'vitest';
import { createDateBucketBoundaries } from '../core/task-due-date';
import { boardEntity, boardProperty } from '../tests/task-board-fixture';
import { toTaskCalendarItem } from './task-calendar';

const due = (value: string, hasTime = false) =>
  boardProperty(
    SYSTEM_PROPERTY_IDS.DUE_DATE,
    { type: 'Date', value, has_time: hasTime } as never,
    'DATE'
  );

describe('toTaskCalendarItem', () => {
  it('keeps a date-only due date on its day for a viewer west of UTC', () => {
    const item = toTaskCalendarItem(
      boardEntity('t', [due('2026-03-01T00:00:00.000Z')]),
      { timeZone: 'America/Los_Angeles', wholeDays: true }
    );
    expect(item.dayKey).toBe('2026-03-01');
  });

  it('places a timed due date by the viewer zone', () => {
    const item = toTaskCalendarItem(
      boardEntity('t', [due('2026-03-01T03:30:00.000Z', true)]),
      { timeZone: 'America/Los_Angeles', wholeDays: true }
    );
    expect(item.dayKey).toBe('2026-02-28');
  });

  it('has no day for a task with no due date', () => {
    const item = toTaskCalendarItem(boardEntity('t'), {
      timeZone: 'UTC',
      wholeDays: true,
    });
    expect(item.dayKey).toBeUndefined();
    expect(item.overdue).toBe(false);
  });

  it('flags an open task past its day as overdue, not a closed one', () => {
    const calendar = createDateBucketBoundaries(
      new Date('2026-03-10T12:00:00.000Z'),
      'UTC'
    );
    const open = toTaskCalendarItem(
      boardEntity('open', [due('2026-03-01T00:00:00.000Z')]),
      { timeZone: 'UTC', wholeDays: true, calendar }
    );
    const closed = toTaskCalendarItem(
      {
        ...boardEntity('done', [due('2026-03-01T00:00:00.000Z')]),
        subType: { type: 'task', is_completed: true },
      },
      { timeZone: 'UTC', wholeDays: true, calendar }
    );
    expect(open.overdue).toBe(true);
    expect(closed.overdue).toBe(false);
    expect(closed.closed).toBe(true);
  });
});
