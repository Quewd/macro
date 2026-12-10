import { afterEach, describe, expect, it } from 'vitest';
import {
  installPressFeedback,
  PRESS_EVENT,
  type PressEnv,
  type PressEventDetail,
  pressScale,
  pressTargetFor,
} from './pressFeedback';

afterEach(() => {
  document.body.innerHTML = '';
});

function press(el: Element, type: 'pointerdown' | 'pointerup' = 'pointerdown') {
  const e = new Event(type, { bubbles: true });
  Object.assign(e, { isPrimary: true, pointerType: 'touch', button: 0 });
  el.dispatchEvent(e);
}

function rig(reduced = false, vibrate = true) {
  const log = {
    vibrates: [] as number[],
    taps: 0,
    animations: [] as { scale: string[]; duration: number }[],
    later: [] as { fn: () => void; ms: number }[],
    clock: 0,
  };
  const env: PressEnv = {
    vibrate: vibrate
      ? (ms) => {
          log.vibrates.push(ms);
          return true;
        }
      : null,
    tapSwitch: () => {
      log.taps += 1;
    },
    prefersReducedMotion: () => reduced,
    animate: (_el, frames, options) => {
      log.animations.push({
        scale: frames.map((f) => String(f.scale)),
        duration: Number(options.duration),
      });
      return { cancel() {} } as Animation;
    },
    now: () => log.clock,
    later: (fn, ms) => log.later.push({ fn, ms }),
  };
  const events: PressEventDetail[] = [];
  const listener = (e: Event) =>
    events.push((e as CustomEvent<PressEventDetail>).detail);
  window.addEventListener(PRESS_EVENT, listener);
  const off = installPressFeedback(document, env);
  return {
    log,
    events,
    off: () => {
      off();
      window.removeEventListener(PRESS_EVENT, listener);
    },
  };
}

describe('pressTargetFor', () => {
  it('finds the button around a nested target and skips disabled or opted-out ones', () => {
    document.body.innerHTML =
      '<button id="a"><span id="in">x</span></button><button id="b" disabled>y</button>' +
      '<div data-no-press><button id="c">z</button></div><div role="button" id="d" aria-disabled="true"></div><p id="p"></p>';
    const q = (id: string) => document.getElementById(id);
    expect(pressTargetFor(q('in'))?.id).toBe('a');
    expect(pressTargetFor(q('b'))).toBeNull();
    expect(pressTargetFor(q('c'))).toBeNull();
    expect(pressTargetFor(q('d'))).toBeNull();
    expect(pressTargetFor(q('p'))).toBeNull();
  });
});

describe('pressScale', () => {
  it('dips a normal button to 0.94 and barely moves a wide surface', () => {
    expect(pressScale(80, 32)).toBeCloseTo(0.94, 3);
    expect(pressScale(1000, 60)).toBeCloseTo(0.99, 3);
    expect(pressScale(0, 0)).toBeGreaterThanOrEqual(0.94);
  });
});

describe('installPressFeedback', () => {
  it('on press: vibrates, tells the backdrop where the button is, dips the button', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    press(document.getElementById('a') as Element);
    expect(r.log.vibrates).toEqual([12]);
    expect(r.events.length).toBe(1);
    expect(r.log.animations[0].scale[0]).toBe('1');
    expect(Number(r.log.animations[0].scale[1])).toBeLessThan(1);
    r.off();
  });

  it('on release: springs back after the minimum hold even for a quick tap', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    const el = document.getElementById('a') as Element;
    press(el);
    r.log.clock = 20;
    press(el, 'pointerup');
    expect(r.log.later[0].ms).toBe(70);
    r.log.later[0].fn();
    const spring = r.log.animations[1];
    expect(spring.scale[1]).toBe('1');
    expect(spring.duration).toBeGreaterThan(300);
    r.off();
  });

  it('falls back to the iOS switch tap when vibrate does not exist', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig(false, false);
    press(document.getElementById('a') as Element);
    expect(r.log.taps).toBe(1);
    r.off();
  });

  it('under reduced motion: still taps and ripples, but never moves the button', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig(true);
    press(document.getElementById('a') as Element);
    expect(r.log.vibrates.length).toBe(1);
    expect(r.events.length).toBe(1);
    expect(r.log.animations.length).toBe(0);
    r.off();
  });

  it('ignores presses that are not on a button, and stops after uninstall', () => {
    document.body.innerHTML = '<p id="p">hi</p><button id="a">go</button>';
    const r = rig();
    press(document.getElementById('p') as Element);
    expect(r.events.length).toBe(0);
    r.off();
    press(document.getElementById('a') as Element);
    expect(r.events.length).toBe(0);
  });
});
