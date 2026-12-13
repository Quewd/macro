import { describe, expect, it } from 'vitest';
import { conversationStart } from './conversation-start';

describe('conversationStart', () => {
  it('reads month, day, year and the time without a space', () => {
    expect(
      conversationStart('2026-12-12T18:00:00Z', 'America/New_York')
    ).toEqual({ date: '12.12.26', time: '1:00PM' });
  });

  it("uses the person's own day, not UTC's", () => {
    expect(
      conversationStart('2027-01-06T03:05:00Z', 'America/New_York')
    ).toEqual({ date: '01.05.27', time: '10:05PM' });
    expect(conversationStart('2027-01-06T03:05:00Z', 'Asia/Tokyo')).toEqual({
      date: '01.06.27',
      time: '12:05PM',
    });
  });

  it('writes midnight as 12', () => {
    expect(conversationStart('2026-12-12T00:07:00Z', 'UTC')?.time).toBe(
      '12:07AM'
    );
  });

  it('is undefined without a start', () => {
    expect(conversationStart(undefined)).toBeUndefined();
    expect(conversationStart('not a date')).toBeUndefined();
  });
});
