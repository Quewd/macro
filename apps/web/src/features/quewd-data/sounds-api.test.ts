import { describe, expect, it } from 'vitest';
import { formatSize } from './sounds-api';

describe('sounds-api', () => {
  it('formats sizes', () => {
    expect(formatSize(null)).toBe('');
    expect(formatSize(500)).toBe('1 KB');
    expect(formatSize(1590898)).toBe('1.5 MB');
  });
});
