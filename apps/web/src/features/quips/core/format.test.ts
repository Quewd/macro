import { describe, expect, it } from 'vitest';
import { initials, quipAge, quipLength, shownHandle } from './format';

const now = Date.parse('2026-12-17T12:00:00Z');

describe('quips formatting', () => {
  it('ages a quip', () => {
    expect(quipAge('2026-12-17T11:59:40Z', now, 'en')).toBe('now');
    expect(quipAge('2026-12-17T11:55:00Z', now, 'en')).toBe('5m');
    expect(quipAge('2026-12-17T09:00:00Z', now, 'en')).toBe('3h');
    expect(quipAge('2026-12-10T12:00:00Z', now, 'en')).toBe('Dec 10');
    expect(quipAge('2025-12-10T12:00:00Z', now, 'en')).toBe('Dec 10, 2025');
  });

  it('counts characters the way the server does', () => {
    expect(quipLength('  hi 👋  ')).toBe(4);
  });

  it('makes initials', () => {
    expect(initials('Ana Lee')).toBe('AL');
    expect(initials('member_1a2b3c')).toBe('M1');
  });

  it('hides a handle the app made up, never showing it beside the name', () => {
    expect(shownHandle('member_5c088e')).toBeUndefined();
    expect(shownHandle('member_5c088e1a2b3c4')).toBeUndefined();
    expect(shownHandle('ana')).toBe('@ana');
    expect(shownHandle('member_of_band')).toBe('@member_of_band');
  });
});
