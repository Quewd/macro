import { describe, expect, it } from 'vitest';
import {
  composerKeyboardInset,
  keyboardBottomInset,
  learnRestingGap,
  type RestingGaps,
  restingGapFor,
  type ViewportOrientation,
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
  const lift = (
    inset: number,
    restingInset: number,
    editing: boolean,
    lifted = 0
  ) => composerKeyboardInset({ inset, restingInset, editing, lifted });

  it('lifts nothing at rest, whatever the gap', () => {
    expect(lift(62, 62, false)).toBe(0);
    expect(lift(0, 0, false)).toBe(0);
    expect(lift(50, 0, false)).toBe(0);
  });

  it('lifts by the keyboard alone over a resting status-bar gap', () => {
    expect(lift(62 + 336, 62, true)).toBe(336);
  });

  it('lifts above a hardware keyboard shortcut bar shorter than a keyboard', () => {
    expect(lift(55, 0, true)).toBe(55);
    expect(lift(62 + 55, 62, true)).toBe(55);
  });

  it('never lifts below where it rests', () => {
    expect(lift(20, 62, true)).toBe(0);
  });
});

describe('learnRestingGap', () => {
  const rest = { editing: false, keyboardVisible: false };

  it('learns a small shortfall at rest, per orientation', () => {
    const gaps = learnRestingGap({}, 'portrait', 62, rest);
    expect(restingGapFor(gaps, 'portrait')).toBe(62);
    expect(restingGapFor(gaps, 'landscape')).toBe(0);
  });

  it('learns a gap that appeared under a focused field with no keyboard, once settled', () => {
    // Rest with no gap; a dialog and the microphone take focus and the
    // viewport comes back 62px short; no keyboard ever opened or closed.
    let gaps = learnRestingGap({}, 'portrait', 0, rest);
    gaps = learnRestingGap(gaps, 'portrait', 62, {
      editing: true,
      keyboardVisible: false,
    });
    gaps = learnRestingGap(gaps, 'portrait', 62, rest);
    expect(restingGapFor(gaps, 'portrait')).toBe(0);
    gaps = learnRestingGap(gaps, 'portrait', 62, { ...rest, settled: true });
    expect(restingGapFor(gaps, 'portrait')).toBe(62);
    expect(
      composerKeyboardInset({
        inset: 62,
        restingInset: restingGapFor(gaps, 'portrait'),
        editing: false,
        lifted: 62,
      })
    ).toBe(0);
  });

  it('never takes a keyboard for the gap, settled or not', () => {
    const gaps = learnRestingGap({ portrait: 62 }, 'portrait', 398, {
      ...rest,
      settled: true,
    });
    expect(restingGapFor(gaps, 'portrait')).toBe(62);
  });

  it('never learns while a field is focused, the keyboard is up, or from a keyboard-sized cover', () => {
    const gaps: RestingGaps = { portrait: 62 };
    const learned = (next: RestingGaps) => restingGapFor(next, 'portrait');
    expect(
      learned(
        learnRestingGap(gaps, 'portrait', 398, {
          editing: true,
          keyboardVisible: true,
        })
      )
    ).toBe(62);
    expect(
      learned(
        learnRestingGap(gaps, 'portrait', 30, {
          editing: false,
          keyboardVisible: true,
        })
      )
    ).toBe(62);
    expect(learned(learnRestingGap(gaps, 'portrait', 398, rest))).toBe(62);
  });
});

/**
 * The phone as the shared rule sees it, step by step: each step is what the
 * visual viewport covers, whether a field has focus, whether the keyboard
 * handler has the keyboard up, and how the phone is held. The gap is learned
 * first (the keyboard handler), then the composer's lift follows.
 */
type Step = {
  inset: number;
  editing: boolean;
  keyboardVisible: boolean;
  orientation?: ViewportOrientation;
};
function run(steps: Step[]) {
  let gaps: RestingGaps = {};
  let lifted = 0;
  return steps.map((step) => {
    const orientation = step.orientation ?? 'portrait';
    gaps = learnRestingGap(gaps, orientation, step.inset, step);
    lifted = composerKeyboardInset({
      inset: step.inset,
      restingInset: restingGapFor(gaps, orientation),
      editing: step.editing,
      lifted,
    });
    return lifted;
  });
}
const KB = 336;

describe.each([0, 62])('the composer with a %ipx resting gap', (gap) => {
  const at = (
    inset: number,
    editing: boolean,
    keyboardVisible: boolean,
    orientation?: ViewportOrientation
  ): Step => ({ inset, editing, keyboardVisible, orientation });

  it('stays above the keyboard moving from one field to another', () => {
    // Rest, focus A, keyboard up, focusout A (body focused for a moment,
    // keyboard still up), focusin B.
    expect(
      run([
        at(gap, false, false),
        at(gap, true, false),
        at(gap + KB, true, true),
        at(gap + KB, false, true),
        at(gap + KB, true, true),
      ])
    ).toEqual([0, 0, KB, KB, KB]);
  });

  it('stays above the keyboard on a blur and a refocus while it is closing', () => {
    // Blur: the handler drops the keyboard flag at once, the keyboard is still
    // on screen and closing, then the field is focused again.
    expect(
      run([
        at(gap, false, false),
        at(gap + KB, true, true),
        at(gap + KB, false, false),
        at(gap + 200, false, false),
        at(gap + 200, true, false),
        at(gap + KB, true, true),
      ])
    ).toEqual([0, KB, KB, 200, 200, KB]);
  });

  it('keeps its place after sending with focus kept, and follows the keyboard down when sending drops focus', () => {
    expect(
      run([
        at(gap, false, false),
        at(gap + KB, true, true),
        at(gap + KB, true, true),
      ])
    ).toEqual([0, KB, KB]);
    const closing = run([
      at(gap, false, false),
      at(gap + KB, true, true),
      at(gap + KB, false, false),
      at(gap + 150, false, false),
      at(gap + 60, false, false),
      at(gap + 10, false, false),
      at(gap, false, false),
    ]);
    expect(closing).toEqual([0, KB, KB, 150, 60, 10, 0]);
    // Never jumps down past the closing keyboard: each step is at least what
    // the keyboard still covers.
    for (let i = 2; i < closing.length; i++) {
      expect(closing[i]).toBeLessThanOrEqual(closing[i - 1]);
    }
  });

  it('learns each orientation at rest and never sinks behind the keyboard after a rotation', () => {
    expect(
      run([
        at(gap, false, false, 'portrait'),
        // Rotate at rest: landscape has its own gap (none here).
        at(0, false, false, 'landscape'),
        at(0 + 200, true, true, 'landscape'),
        // Rotate back with the keyboard up: portrait's gap is known.
        at(gap + KB, true, true, 'portrait'),
      ])
    ).toEqual([0, 0, 200, KB]);
    // Rotated with the keyboard up into an orientation never seen at rest:
    // its gap is unknown, so the composer rides a gap high, never low.
    expect(
      run([
        at(gap, false, false, 'portrait'),
        at(gap + KB, true, true, 'portrait'),
        at(gap + 200, true, true, 'landscape'),
      ])
    ).toEqual([0, KB, gap + 200]);
  });
});
