import { describe, expect, it } from 'vitest';
import {
  quewCardDeadline,
  quewCardProgress,
  quewCardStatus,
  quewCardTimestamp,
  quewCountdown,
} from './quew-card';

const TZ = 'UTC';
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('quewCardStatus', () => {
  it('names closed and review states before any date', () => {
    const late = NOW - DAY;
    expect(quewCardStatus({ status: 'completed', due: late, now: NOW })).toBe(
      'Completed'
    );
    // Legacy: the completed line carries when ("Completed Oct 30, 2:53 PM").
    expect(
      quewCardStatus({
        status: 'completed',
        now: NOW,
        completedAt: '2026-10-30T14:53:00Z',
        timeZone: 'UTC',
      })
    ).toBe('Completed Oct 30, 2:53 PM');
    expect(quewCardStatus({ status: 'canceled', due: late, now: NOW })).toBe(
      'Cancelled'
    );
    expect(quewCardStatus({ status: 'in_review', due: late, now: NOW })).toBe(
      'Delivered'
    );
    expect(
      quewCardStatus({
        status: 'in_review',
        due: late,
        now: NOW,
        viewerIsClient: true,
      })
    ).toBe('Ready to review');
  });

  it('turns Late at the deadline for open tasks', () => {
    expect(quewCardStatus({ status: 'in_progress', due: NOW, now: NOW })).toBe(
      'Late'
    );
    expect(
      quewCardStatus({ status: 'not_started', due: NOW - 1, now: NOW })
    ).toBe('Late');
    expect(quewCardStatus({ status: undefined, due: NOW - 1, now: NOW })).toBe(
      'Late'
    );
  });

  it('says Not started until work begins', () => {
    expect(
      quewCardStatus({ status: 'not_started', due: NOW + DAY, now: NOW })
    ).toBe('Not started');
    expect(quewCardStatus({ status: undefined, now: NOW })).toBe('Not started');
  });

  it('reads the due date the way people say it', () => {
    const due = (ms: number) =>
      quewCardStatus({
        status: 'in_progress',
        due: NOW + ms,
        now: NOW,
        timeZone: TZ,
      });
    expect(due(3 * HOUR)).toBe('Due today, 3:00 PM');
    expect(due(DAY)).toBe('Due tomorrow, 12:00 PM');
    expect(due(3 * DAY)).toBe('Due Friday, 12:00 PM');
    expect(due(10 * DAY)).toBe('Due Dec 18, 12:00 PM');
    expect(quewCardStatus({ status: 'in_progress', now: NOW })).toBe(
      'In progress'
    );
  });
});

describe('quewCardDeadline', () => {
  it('runs a date with no time of day to the end of that day', () => {
    const midnight = Date.UTC(2026, 11, 8);
    const deadline = quewCardDeadline(midnight, false, TZ);
    expect(deadline).toBe(midnight + DAY - 1);
    // Noon on the due day: still open, named by the day alone.
    expect(
      quewCardStatus({
        status: 'in_progress',
        due: deadline,
        now: NOW,
        timeZone: TZ,
        wholeDay: true,
      })
    ).toBe('Due today');
    expect(quewCountdown(deadline, NOW)?.overdue).toBe(false);
    expect(quewCardDeadline(midnight, true, TZ)).toBe(midnight);
    expect(quewCardDeadline(undefined, false, TZ)).toBeNull();
  });

  it('keeps a date stored late in its day on that day', () => {
    const zone = 'America/Los_Angeles';
    // "Today" saved as 23:59:59 Pacific on Dec 8 (Dec 9, 07:59:59 UTC).
    const stored = Date.UTC(2026, 11, 9, 7, 59, 59);
    const deadline = quewCardDeadline(stored, false, zone);
    expect(deadline).toBe(Date.UTC(2026, 11, 9, 8) - 1);
    // 10:00 Pacific on Dec 8: due today, about 14 hours left, not a day more.
    const morning = Date.UTC(2026, 11, 8, 18);
    expect(
      quewCardStatus({
        status: 'in_progress',
        due: deadline,
        now: morning,
        timeZone: zone,
        wholeDay: true,
      })
    ).toBe('Due today');
    expect(quewCountdown(deadline, morning)).toMatchObject({
      overdue: false,
      days: 0,
      hours: 13,
    });
  });
});

describe('quewCountdown', () => {
  it('splits the time left into days, hours and minutes', () => {
    expect(quewCountdown(NOW + 2 * DAY + 4 * HOUR + 12 * 60_000, NOW)).toEqual({
      overdue: false,
      urgent: false,
      days: 2,
      hours: 4,
      minutes: 12,
    });
  });

  it('is urgent inside twelve hours and overdue after the deadline', () => {
    expect(quewCountdown(NOW + 12 * HOUR, NOW)?.urgent).toBe(true);
    expect(quewCountdown(NOW + 12 * HOUR + 60_000, NOW)?.urgent).toBe(false);
    expect(quewCountdown(NOW - 90 * 60_000, NOW)).toEqual({
      overdue: true,
      urgent: true,
      days: 0,
      hours: 1,
      minutes: 30,
    });
  });

  it('has nothing to show without a valid date', () => {
    expect(quewCountdown(undefined, NOW)).toBeNull();
    expect(quewCountdown('not a date', NOW)).toBeNull();
  });
});

describe('quewCardProgress', () => {
  it('fills by the share of the window that has passed', () => {
    expect(
      quewCardProgress({
        status: 'in_progress',
        start: NOW - DAY,
        due: NOW + 3 * DAY,
        now: NOW,
      })
    ).toEqual({ percent: 25, tone: 'active', hasFill: true, marker: true });
  });

  it('is full and red when late, full and green when closed', () => {
    expect(
      quewCardProgress({
        status: 'in_progress',
        start: NOW - 2 * DAY,
        due: NOW - DAY,
        now: NOW,
      })
    ).toEqual({
      percent: 100,
      tone: 'destructive',
      hasFill: true,
      marker: true,
    });
    expect(quewCardProgress({ status: 'completed', now: NOW })).toEqual({
      percent: 100,
      tone: 'success',
      hasFill: true,
      marker: true,
    });
  });

  it('waits on order requirements with no due date: empty track, no marker', () => {
    expect(
      quewCardProgress({ status: 'in_progress', start: NOW - DAY, now: NOW })
    ).toEqual({ percent: 0, tone: 'neutral', hasFill: false, marker: false });
  });

  it('has no window before the work starts: marker on the empty track', () => {
    expect(
      quewCardProgress({ status: 'not_started', due: NOW + DAY, now: NOW })
    ).toEqual({ percent: 0, tone: 'neutral', hasFill: false, marker: true });
  });

  it('shows the empty track with no deadline or when cancelled', () => {
    expect(
      quewCardProgress({ status: 'not_started', start: NOW - DAY, now: NOW })
        .hasFill
    ).toBe(false);
    expect(
      quewCardProgress({ status: 'canceled', due: NOW - DAY, now: NOW }).hasFill
    ).toBe(false);
  });

  it('never reaches full before the deadline', () => {
    expect(
      quewCardProgress({
        status: 'in_progress',
        start: NOW - 1000 * DAY,
        due: NOW + 1,
        now: NOW,
      }).percent
    ).toBe(99);
  });
});

describe('quewCardTimestamp', () => {
  it('reads dates, ISO strings, milliseconds and seconds', () => {
    expect(quewCardTimestamp(new Date(NOW))).toBe(NOW);
    expect(quewCardTimestamp(new Date(NOW).toISOString())).toBe(NOW);
    expect(quewCardTimestamp(NOW)).toBe(NOW);
    expect(quewCardTimestamp(NOW / 1000)).toBe(NOW);
    expect(quewCardTimestamp(null)).toBeNull();
  });
});
