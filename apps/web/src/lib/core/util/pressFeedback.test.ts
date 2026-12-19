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

function press(
  el: Element,
  type:
    | 'pointerdown'
    | 'pointerup'
    | 'pointermove'
    | 'pointercancel' = 'pointerdown',
  extra: {
    pointerType?: string;
    x?: number;
    y?: number;
    primary?: boolean;
  } = {}
) {
  const e = new Event(type, { bubbles: true });
  Object.assign(e, {
    isPrimary: extra.primary ?? true,
    pointerType: extra.pointerType ?? 'mouse',
    button: 0,
    clientX: extra.x ?? 0,
    clientY: extra.y ?? 0,
  });
  el.dispatchEvent(e);
}

function rig(reduced = false, vibrate = true, owns = false) {
  const own = { value: owns };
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
    ownsMotion: () => own.value,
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
    own,
    events,
    off: () => {
      off();
      window.removeEventListener(PRESS_EVENT, listener);
    },
  };
}

describe('iOS switch tap', () => {
  it('never lets its synthetic click reach the page, so popovers stay open', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const outside: Event[] = [];
    const onClick = (e: Event) => outside.push(e);
    document.addEventListener('click', onClick);
    const off = installPressFeedback(document);
    press(document.getElementById('a') as Element, 'pointerdown', {
      pointerType: 'touch',
    });
    press(document.getElementById('a') as Element, 'pointerup', {
      pointerType: 'touch',
    });
    off();
    document.removeEventListener('click', onClick);
    expect(document.querySelector('input[switch]')).not.toBeNull();
    expect(outside.length).toBe(0);
  });
});

describe('iOS switch tap focus', () => {
  // iOS focuses the labelled switch when the label is clicked. With the
  // keyboard up that blurred the editor, dropped the keyboard and moved the
  // Send button before its click: the first Send tap did nothing.
  it('leaves focus in the editor the buzz was fired from', () => {
    document.body.innerHTML =
      '<div id="ed" contenteditable="true" tabindex="0"></div><button id="send">send</button>';
    const editor = document.getElementById('ed') as HTMLElement;
    const send = document.getElementById('send') as HTMLElement;
    editor.focus();
    const off = installPressFeedback(document);
    const input = () => document.querySelector('input[switch]');
    // First buzz creates the switch; iOS then moves focus onto it on click.
    document.addEventListener(
      'click',
      () => (input() as HTMLElement | null)?.focus(),
      true
    );
    for (let i = 0; i < 2; i++) {
      press(send, 'pointerdown', { pointerType: 'touch' });
      press(send, 'pointerup', { pointerType: 'touch' });
    }
    off();
    expect(document.activeElement).toBe(editor);
  });
});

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
  const btn = () => document.getElementById('a') as Element;

  it('mouse press: vibrates, tells the backdrop where the button is, dips the button', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    press(btn());
    expect(r.log.vibrates).toEqual([12]);
    expect(r.events.map((e) => e.kind)).toEqual(['button']);
    expect(r.log.animations[0].scale[0]).toBe('1');
    expect(Number(r.log.animations[0].scale[1])).toBeLessThan(0.95);
    r.off();
  });

  it('touch tap: dips at once but buzzes and ripples only when the finger lifts in place', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    press(btn(), 'pointerdown', { pointerType: 'touch', x: 10, y: 10 });
    expect(r.log.animations.length).toBe(1);
    expect(r.log.vibrates.length).toBe(0);
    expect(r.events.length).toBe(0);
    press(btn(), 'pointermove', { pointerType: 'touch', x: 12, y: 11 });
    press(btn(), 'pointerup', { pointerType: 'touch', x: 12, y: 11 });
    expect(r.log.vibrates).toEqual([12]);
    expect(r.events.length).toBe(1);
    r.off();
  });

  it('touch scroll that starts on a button never buzzes or ripples, and lets the button spring back', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    press(btn(), 'pointerdown', { pointerType: 'touch', x: 10, y: 10 });
    press(btn(), 'pointermove', { pointerType: 'touch', x: 10, y: 40 });
    press(btn(), 'pointercancel', { pointerType: 'touch' });
    expect(r.log.vibrates.length).toBe(0);
    expect(r.events.length).toBe(0);
    expect(r.log.later.length).toBe(1);
    r.off();
  });

  it('release springs back after the minimum hold even for a quick tap', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    press(btn());
    r.log.clock = 20;
    press(btn(), 'pointerup');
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
    press(btn(), 'pointerdown', { pointerType: 'touch' });
    press(btn(), 'pointerup', { pointerType: 'touch' });
    expect(r.log.taps).toBe(1);
    r.off();
  });

  it('never runs the iOS switch tap for a mouse press', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig(false, false);
    press(btn());
    expect(r.log.taps).toBe(0);
    r.off();
  });

  it('a quick re-tap while the button is still springing back dips again', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    press(btn());
    press(btn(), 'pointerup');
    r.log.later[0].fn(); // spring-back starts
    r.own.value = true; // the running spring now reads as scale/translate on the element
    r.log.clock = 100;
    press(btn());
    expect(r.log.animations.length).toBe(3);
    r.off();
  });

  it('a touch scroll that starts on empty space makes no ripple; a tap on empty space does', () => {
    document.body.innerHTML = '<p id="p">hi</p>';
    const r = rig();
    const p = document.getElementById('p') as Element;
    press(p, 'pointerdown', { pointerType: 'touch', x: 20, y: 20 });
    expect(r.events.length).toBe(0);
    press(p, 'pointermove', { pointerType: 'touch', x: 20, y: 80 });
    press(p, 'pointerup', { pointerType: 'touch' });
    expect(r.events.length).toBe(0);
    press(p, 'pointerdown', { pointerType: 'touch', x: 30, y: 30 });
    press(p, 'pointerup', { pointerType: 'touch' });
    expect(r.events).toEqual([
      { kind: 'space', left: 30, right: 30, top: 30, bottom: 30 },
    ]);
    r.off();
  });

  it('ignores a second finger lifting: the first press is not released or counted early', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    press(btn(), 'pointerdown', { pointerType: 'touch', x: 5, y: 5 });
    press(btn(), 'pointerup', { pointerType: 'touch', primary: false });
    expect(r.events.length).toBe(0);
    expect(r.log.later.length).toBe(0);
    press(btn(), 'pointerup', { pointerType: 'touch' });
    expect(r.events.length).toBe(1);
    r.off();
  });

  it('reduced motion keeps a small instant dip (0.97), no drop and no spring, and still taps and ripples', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig(true);
    press(btn());
    expect(r.log.vibrates.length).toBe(1);
    expect(r.events.length).toBe(1);
    expect(r.log.animations.length).toBe(1);
    expect(r.log.animations[0].scale[1]).toBe('0.97');
    expect(r.log.animations[0].duration).toBe(0);
    press(btn(), 'pointerup');
    r.log.later[0].fn();
    expect(r.log.animations.length).toBe(1);
    r.off();
  });

  it('a button that sets its own scale or translate keeps its motion but still buzzes and ripples', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig(false, true, true);
    press(btn());
    expect(r.log.animations.length).toBe(0);
    expect(r.log.vibrates.length).toBe(1);
    expect(r.events.length).toBe(1);
    r.off();
  });

  it('empty space gets a small ripple and no haptic; data-no-press gets nothing', () => {
    document.body.innerHTML =
      '<p id="p">hi</p><div data-no-press><button id="a">go</button><p id="q"></p></div>';
    const r = rig();
    press(document.getElementById('p') as Element, 'pointerdown', {
      x: 40,
      y: 50,
    });
    expect(r.events).toEqual([
      { kind: 'space', left: 40, right: 40, top: 50, bottom: 50 },
    ]);
    expect(r.log.vibrates.length).toBe(0);
    press(btn());
    press(document.getElementById('q') as Element);
    expect(r.events.length).toBe(1);
    r.off();
  });

  it('stops after uninstall', () => {
    document.body.innerHTML = '<button id="a">go</button>';
    const r = rig();
    r.off();
    press(btn());
    expect(r.events.length).toBe(0);
  });
});
