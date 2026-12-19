import { describe, expect, it } from 'vitest';
import { nextVoiceMode } from './mode';

describe('nextVoiceMode', () => {
  it('cycles plain, yap, assist where Assist exists', () => {
    expect(nextVoiceMode('plain', true)).toBe('yap');
    expect(nextVoiceMode('yap', true)).toBe('assist');
    expect(nextVoiceMode('assist', true)).toBe('plain');
  });
  it('skips Assist outside iQ', () => {
    expect(nextVoiceMode('yap', false)).toBe('plain');
    expect(nextVoiceMode('assist', false)).toBe('plain');
  });
});
