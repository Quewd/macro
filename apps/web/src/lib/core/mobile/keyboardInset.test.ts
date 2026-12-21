import { describe, expect, it } from 'vitest';
import {
  composerKeyboardInset,
  KEYBOARD_MIN_INSET,
  keyboardBottomInset,
} from './keyboardInset';

describe('keyboardBottomInset', () => {
  it('lifts by the height the keyboard covers', () => {
    expect(keyboardBottomInset(844, { height: 508, offsetTop: 0 })).toBe(336);
  });

  it('counts a scrolled visual viewport', () => {
    expect(keyboardBottomInset(844, { height: 508, offsetTop: 100 })).toBe(236);
  });

  it('is zero with no keyboard or an already shrunk layout', () => {
    expect(keyboardBottomInset(844, { height: 844, offsetTop: 0 })).toBe(0);
    expect(keyboardBottomInset(508, { height: 508, offsetTop: 0 })).toBe(0);
  });

  it('is zero without visualViewport', () => {
    expect(keyboardBottomInset(844, undefined)).toBe(0);
  });
});

describe('composerKeyboardInset', () => {
  it('ignores a shrink too small to be a keyboard', () => {
    expect(composerKeyboardInset(62, false)).toBe(0);
    expect(composerKeyboardInset(KEYBOARD_MIN_INSET, false)).toBe(0);
  });

  it('lifts above a real keyboard', () => {
    expect(composerKeyboardInset(336, false)).toBe(336);
  });

  it('keeps any inset while the keyboard is known to be up', () => {
    expect(composerKeyboardInset(40, true)).toBe(40);
  });
});
