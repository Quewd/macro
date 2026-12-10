import { describe, expect, it } from 'vitest';
import { keyboardBottomInset } from './keyboardInset';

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
