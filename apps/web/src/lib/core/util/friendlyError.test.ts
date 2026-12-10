import { describe, expect, it } from 'vitest';
import {
  friendlyError,
  GENERIC_ERROR_MESSAGE,
  OFFLINE_ERROR_MESSAGE,
} from './friendlyError';

describe('friendlyError', () => {
  it('keeps plain text', () => {
    expect(friendlyError('That invite has expired.')).toBe(
      'That invite has expired.'
    );
  });
  it('swaps transport detail for the generic message', () => {
    expect(friendlyError('HTTP error! status: 502')).toBe(
      GENERIC_ERROR_MESSAGE
    );
    expect(friendlyError('TypeError: x is undefined')).toBe(
      GENERIC_ERROR_MESSAGE
    );
    expect(friendlyError('{"error":"db"}')).toBe(GENERIC_ERROR_MESSAGE);
  });
  it('uses the fallback for empty or very long text', () => {
    expect(friendlyError('', 'Nope')).toBe('Nope');
    expect(friendlyError('x'.repeat(200))).toBe(GENERIC_ERROR_MESSAGE);
  });
  it('words browser network failures as offline', () => {
    expect(friendlyError('Failed to fetch')).toBe(OFFLINE_ERROR_MESSAGE);
    expect(friendlyError('Load failed')).toBe(OFFLINE_ERROR_MESSAGE);
    expect(
      friendlyError('NetworkError when attempting to fetch resource.')
    ).toBe(OFFLINE_ERROR_MESSAGE);
  });
});
