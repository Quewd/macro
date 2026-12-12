import { describe, expect, it } from 'vitest';
import { formatInboxTime } from './utils';

describe('formatInboxTime', () => {
  const now = new Date(2026, 11, 12, 15, 0);

  it('gives the time for today', () => {
    expect(
      formatInboxTime(new Date(2026, 11, 12, 13, 24), now).replace(/\s/u, ' ')
    ).toBe('1:24 PM');
  });

  it('says yesterday by calendar day, not by hours', () => {
    expect(formatInboxTime(new Date(2026, 11, 11, 23, 59), now)).toBe(
      'Yesterday'
    );
  });

  it('gives the weekday within the week and the date before it', () => {
    expect(formatInboxTime(new Date(2026, 11, 8, 9, 0), now)).toBe('Tuesday');
    expect(formatInboxTime(new Date(2026, 11, 5, 9, 0), now)).toBe('12/5/26');
  });

  it('gives back a value that is no date', () => {
    expect(formatInboxTime('not a date', now)).toBe('not a date');
  });
});
