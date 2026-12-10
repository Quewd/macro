import { describe, expect, it } from 'vitest';
import { isValidEmailAddress } from './email';

describe('isValidEmailAddress', () => {
  it('accepts ordinary addresses', () => {
    expect(isValidEmailAddress('qa-test@example.com')).toBe(true);
    expect(isValidEmailAddress('  a.b+c@sub.example.co  ')).toBe(true);
  });
  it('rejects text that is not an address', () => {
    for (const value of ['', 'abc', 'abc@', 'abc@example', '@example.com'])
      expect(isValidEmailAddress(value)).toBe(false);
  });
});
