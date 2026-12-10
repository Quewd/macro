import { describe, expect, it } from 'vitest';
import { formatCompactAge } from './compact-age';

describe('formatCompactAge', () => {
  const now = new Date('2026-12-10T18:00:00');
  const ago = (ms: number) => new Date(now.getTime() - ms);

  it('reads minutes, hours, days and weeks in a few characters', () => {
    expect(formatCompactAge(ago(20_000), now)).toBe('now');
    expect(formatCompactAge(ago(5 * 60_000), now)).toBe('5m');
    expect(formatCompactAge(ago(17 * 3_600_000), now)).toBe('17h');
    expect(formatCompactAge(ago(3 * 86_400_000), now)).toBe('3d');
    expect(formatCompactAge(ago(15 * 86_400_000), now)).toBe('2w');
  });

  it('falls back to the date for older chats', () => {
    expect(formatCompactAge(new Date('2026-03-05T12:00:00'), now)).toBe(
      'Mar 5'
    );
    expect(formatCompactAge(new Date('2025-03-05T12:00:00'), now)).toBe(
      'Mar 5, 2025'
    );
  });

  it('says nothing for a missing or unreadable date', () => {
    expect(formatCompactAge(undefined, now)).toBeUndefined();
    expect(formatCompactAge('not a date', now)).toBeUndefined();
  });
});
