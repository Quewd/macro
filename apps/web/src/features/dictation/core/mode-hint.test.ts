import { describe, expect, it } from 'vitest';
import {
  MODE_HINT_USES,
  modeHintKey,
  parseModeHintUses,
  showModeHint,
} from './mode-hint';

describe('mode hint', () => {
  it('names the mode for the first few recordings, then only its icon', () => {
    expect(showModeHint(0)).toBe(true);
    expect(showModeHint(MODE_HINT_USES - 1)).toBe(true);
    expect(showModeHint(MODE_HINT_USES)).toBe(false);
  });

  it('reads a missing or broken count as none', () => {
    expect(parseModeHintUses(null)).toBe(0);
    expect(parseModeHintUses('nope')).toBe(0);
    expect(parseModeHintUses('-2')).toBe(0);
    expect(parseModeHintUses('2')).toBe(2);
  });

  it('keeps each mode apart', () => {
    expect(modeHintKey('plain')).not.toBe(modeHintKey('yap'));
  });
});
