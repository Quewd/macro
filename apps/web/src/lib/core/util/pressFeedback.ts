/**
 * App-wide press feedback: a quick physical dip (scale and drop) on a pressed button, a
 * springy return on release, a short haptic tap, and a `quewd:press` event the Home
 * backdrop turns into a ripple (under the button, or a smaller one on empty space).
 *
 * The dip uses the individual `scale` and `translate` properties so it never fights a
 * button's own `transform`. A button that already sets `scale` or `translate` (hover
 * lifts, Tailwind `scale-*` / `-translate-*`) keeps its own motion and only gets the
 * haptic and ripple. Put `data-no-press` on any element, or its parent, to opt out.
 */

export const PRESS_EVENT = 'quewd:press';
export type PressKind = 'button' | 'space';
export type PressEventDetail = {
  kind: PressKind;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

const PRESS_SELECTOR = 'button, [role="button"]';
/** Shrink a big surface (a full-width row) by at most this many px, never more than MAX_SHRINK. */
const MAX_SHRINK_PX = 10;
const MAX_SHRINK = 0.06;
const REDUCED_SCALE = 0.97;
const DROP_PX = 2;
const PRESS_MS = 70;
const SPRING_MS = 460;
const SPRING_EASING = 'cubic-bezier(.3, 1.9, .5, 1)';
/** A quick tap still shows the dip. */
const MIN_HOLD_MS = 90;
const VIBRATE_MS = 12;
/** A touch that travels further than this is a scroll, not a tap. */
const TAP_SLOP_PX = 8;

/** The pressable ancestor of a pointer target, or null when it is disabled or opted out. */
export function pressTargetFor(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-no-press]')) return null;
  const el = target.closest<HTMLElement>(PRESS_SELECTOR);
  if (!el) return null;
  if (el instanceof HTMLButtonElement && el.disabled) return null;
  if (el.getAttribute('aria-disabled') === 'true') return null;
  return el;
}

/** 0.94 for a normal button; closer to 1 for wide or tall surfaces so they never lurch. */
export function pressScale(width: number, height: number): number {
  const biggest = Math.max(width, height, 1);
  return 1 - Math.min(MAX_SHRINK, MAX_SHRINK_PX / biggest);
}

export type PressEnv = {
  /** `navigator.vibrate` where it exists (Android Chrome); absent on iOS Safari. */
  vibrate: ((ms: number) => boolean) | null;
  /** iOS 18+ Safari taps when a switch checkbox is toggled; used when there is no vibrate. */
  tapSwitch: () => void;
  prefersReducedMotion: () => boolean;
  /** True when the element already sets its own `scale` or `translate`. */
  ownsMotion: (el: HTMLElement) => boolean;
  animate: (
    el: HTMLElement,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions
  ) => Animation | null;
  now: () => number;
  later: (fn: () => void, ms: number) => void;
};

type Held = {
  at: number;
  scale: number;
  drop: number;
  instant: boolean;
  anim: Animation | null;
};

export function installPressFeedback(
  doc: Document = document,
  env: PressEnv = defaultEnv(doc)
): () => void {
  const win = doc.defaultView ?? window;
  const held = new Map<HTMLElement, Held>();
  /** Touch presses wait for the finger to lift without travelling before they buzz and ripple. */
  let pending: {
    x: number;
    y: number;
    rect: PressEventDetail;
    haptic: boolean;
    pointerType: string;
  } | null = null;
  /** Elements whose scale/translate are ours (pressed, or still springing back). */
  const ours = new Map<HTMLElement, number>();
  const springs = new Map<HTMLElement, Animation | null>();

  const emit = (detail: PressEventDetail) =>
    win.dispatchEvent(
      new CustomEvent<PressEventDetail>(PRESS_EVENT, { detail })
    );
  const rectOf = (el: HTMLElement): PressEventDetail => {
    const b = el.getBoundingClientRect();
    return {
      kind: 'button',
      left: b.left,
      top: b.top,
      right: b.right,
      bottom: b.bottom,
    };
  };
  const buzz = (pointerType: string) => {
    if (env.vibrate) env.vibrate(VIBRATE_MS);
    else if (pointerType !== 'mouse') env.tapSwitch();
  };

  const dip = (el: HTMLElement) => {
    // Our own dip or spring-back also shows up as scale/translate: a quick re-tap must not
    // mistake it for the button's own motion.
    const mine = (ours.get(el) ?? 0) > env.now();
    if (!mine && env.ownsMotion(el)) return;
    springs.get(el)?.cancel();
    springs.delete(el);
    ours.set(el, Number.POSITIVE_INFINITY);
    const box = el.getBoundingClientRect();
    const instant = env.prefersReducedMotion();
    const scale = instant ? REDUCED_SCALE : pressScale(box.width, box.height);
    const drop = instant ? 0 : DROP_PX;
    const anim = env.animate(
      el,
      [
        { scale: '1', translate: '0 0' },
        { scale: String(scale), translate: `0 ${drop}px` },
      ],
      { duration: instant ? 0 : PRESS_MS, easing: 'ease-out', fill: 'forwards' }
    );
    held.set(el, { at: env.now(), scale, drop, instant, anim });
  };

  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = pressTargetFor(e.target);
    if (!el) {
      if (e.target instanceof Element && e.target.closest('[data-no-press]'))
        return;
      const spot: PressEventDetail = {
        kind: 'space',
        left: e.clientX,
        right: e.clientX,
        top: e.clientY,
        bottom: e.clientY,
      };
      // A touch that starts on empty space may be a scroll: ripple only if it turns out a tap.
      if (e.pointerType === 'mouse') emit(spot);
      else
        pending = {
          x: e.clientX,
          y: e.clientY,
          rect: spot,
          haptic: false,
          pointerType: e.pointerType,
        };
      return;
    }
    dip(el);
    const rect = rectOf(el);
    if (e.pointerType === 'mouse') {
      buzz(e.pointerType);
      emit(rect);
    } else {
      pending = {
        x: e.clientX,
        y: e.clientY,
        rect,
        haptic: true,
        pointerType: e.pointerType,
      };
    }
  };

  const onMove = (e: PointerEvent) => {
    if (!e.isPrimary || !pending) return;
    if (
      Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > TAP_SLOP_PX
    ) {
      pending = null;
      release();
    }
  };

  const onUp = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    if (pending) {
      if (pending.haptic) buzz(pending.pointerType);
      emit(pending.rect);
      pending = null;
    }
    release();
  };

  const onCancel = (e?: PointerEvent) => {
    if (e && !e.isPrimary) return;
    pending = null;
    release();
  };

  function release() {
    for (const [el, state] of held) {
      held.delete(el);
      env.later(
        () => {
          state.anim?.cancel();
          if (state.instant) {
            ours.delete(el);
            return;
          }
          ours.set(el, env.now() + SPRING_MS + 50);
          springs.set(
            el,
            env.animate(
              el,
              [
                { scale: String(state.scale), translate: `0 ${state.drop}px` },
                { scale: '1', translate: '0 0' },
              ],
              { duration: SPRING_MS, easing: SPRING_EASING }
            )
          );
        },
        state.instant ? 0 : Math.max(0, MIN_HOLD_MS - (env.now() - state.at))
      );
    }
  }

  const cap = { capture: true, passive: true } as const;
  doc.addEventListener('pointerdown', onDown, cap);
  doc.addEventListener('pointermove', onMove, cap);
  doc.addEventListener('pointerup', onUp, cap);
  doc.addEventListener('pointercancel', onCancel, cap);
  const onBlur = () => onCancel();
  win.addEventListener('blur', onBlur);
  return () => {
    doc.removeEventListener('pointerdown', onDown, { capture: true });
    doc.removeEventListener('pointermove', onMove, { capture: true });
    doc.removeEventListener('pointerup', onUp, { capture: true });
    doc.removeEventListener('pointercancel', onCancel, { capture: true });
    win.removeEventListener('blur', onBlur);
  };
}

function defaultEnv(doc: Document): PressEnv {
  const win = doc.defaultView ?? window;
  let tap: HTMLLabelElement | null = null;
  return {
    vibrate:
      typeof win.navigator.vibrate === 'function'
        ? (ms) => win.navigator.vibrate(ms)
        : null,
    tapSwitch: () => {
      if (!tap) {
        tap = doc.createElement('label');
        tap.setAttribute('aria-hidden', 'true');
        tap.style.cssText =
          'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:.01;pointer-events:none;overflow:hidden';
        const input = doc.createElement('input');
        input.type = 'checkbox';
        input.setAttribute('switch', '');
        input.tabIndex = -1;
        tap.append(input);
        // The synthetic click must not reach the app: it would count as an outside click
        // and close popovers.
        tap.addEventListener('click', (e) => e.stopPropagation());
        doc.body.append(tap);
      }
      // iOS focuses the switch when its label is clicked. That would blur an
      // editor under the finger, drop the keyboard and move the button before
      // its click lands, so put focus back where it was.
      const before = doc.activeElement;
      tap.click();
      if (
        before instanceof HTMLElement &&
        before !== doc.body &&
        doc.activeElement !== before
      ) {
        before.focus({ preventScroll: true });
      }
    },
    prefersReducedMotion: () =>
      win.matchMedia('(prefers-reduced-motion: reduce)').matches,
    ownsMotion: (el) => {
      const s = win.getComputedStyle(el);
      return s.scale !== 'none' || s.translate !== 'none';
    },
    animate: (el, keyframes, options) =>
      typeof el.animate === 'function' ? el.animate(keyframes, options) : null,
    now: () => win.performance.now(),
    later: (fn, ms) => {
      win.setTimeout(fn, ms);
    },
  };
}
