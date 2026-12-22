import { describe, expect, it } from 'vitest';
import { composerKeyboardInset, keyboardBottomInset } from './keyboardInset';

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
  it('lifts nothing at rest, whatever the gap', () => {
    expect(
      composerKeyboardInset({ inset: 62, restingInset: 62, editing: false })
    ).toBe(0);
    expect(
      composerKeyboardInset({ inset: 336, restingInset: 0, editing: false })
    ).toBe(0);
  });

  it('lifts by the keyboard alone over a resting status-bar gap', () => {
    expect(
      composerKeyboardInset({
        inset: 62 + 336,
        restingInset: 62,
        editing: true,
      })
    ).toBe(336);
  });

  it('lifts above a hardware keyboard shortcut bar shorter than a keyboard', () => {
    expect(
      composerKeyboardInset({ inset: 55, restingInset: 0, editing: true })
    ).toBe(55);
    expect(
      composerKeyboardInset({ inset: 62 + 55, restingInset: 62, editing: true })
    ).toBe(55);
  });

  it('never lifts below where it rests', () => {
    expect(
      composerKeyboardInset({ inset: 20, restingInset: 62, editing: true })
    ).toBe(0);
  });
});
