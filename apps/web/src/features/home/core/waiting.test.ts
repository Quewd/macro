import { describe, expect, it } from 'vitest';
import {
  formatWaiting,
  unreadFirst,
  waitingClockHands,
  waitingSince,
} from './waiting';

const MIN = 60_000;

describe('formatWaiting', () => {
  it('counts up in compact units', () => {
    expect(formatWaiting(0)).toBe('<1m');
    expect(formatWaiting(59_000)).toBe('<1m');
    expect(formatWaiting(2 * MIN)).toBe('2m');
    expect(formatWaiting(59 * MIN + 59_000)).toBe('59m');
    expect(formatWaiting(60 * MIN)).toBe('1h');
    expect(formatWaiting(65 * MIN)).toBe('1h 5m');
    expect(formatWaiting(23 * 60 * MIN + 59 * MIN)).toBe('23h 59m');
    expect(formatWaiting(3 * 24 * 60 * MIN + 5 * MIN)).toBe('3d');
  });

  it('never shows a negative wait', () => {
    expect(formatWaiting(-5000)).toBe('<1m');
  });
});

describe('waitingClockHands', () => {
  it('sweeps the long hand each minute and the short hand each hour', () => {
    expect(waitingClockHands(15_000)).toEqual({ long: 90, short: 1.5 });
    expect(waitingClockHands(30 * MIN)).toEqual({ long: 0, short: 180 });
  });
});

describe('waitingSince', () => {
  it('starts at the oldest unseen notification', () => {
    expect(
      waitingSince(
        [
          { created_at: '2026-12-10T10:05:00Z', state: 'unseen' },
          { created_at: '2026-12-10T10:00:00Z', state: 'seen' },
          { created_at: '2026-12-10T10:02:00Z', state: 'unseen' },
        ],
        1
      )
    ).toBe(Date.parse('2026-12-10T10:02:00Z'));
  });

  it('falls back to last activity without unseen notifications', () => {
    expect(waitingSince(undefined, 42)).toBe(42);
    expect(waitingSince([], undefined)).toBeUndefined();
  });
});

describe('unreadFirst', () => {
  it('lifts unread items, newest first, and keeps the rest in order', () => {
    const items = [
      { id: 'a', at: 5, unread: false },
      { id: 'b', at: 1, unread: true },
      { id: 'c', at: 4, unread: false },
      { id: 'd', at: 3, unread: true },
    ];
    expect(
      unreadFirst(
        items,
        (item) => item.unread,
        (item) => item.at
      ).map((item) => item.id)
    ).toEqual(['d', 'b', 'a', 'c']);
  });
});
