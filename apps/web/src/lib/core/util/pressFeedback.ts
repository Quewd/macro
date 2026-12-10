/**
 * App-wide press feedback for buttons: a quick physical dip (scale and drop) on press, a
 * springy return on release, a short haptic tap, and a `quewd:press` event the Home
 * backdrop turns into a ripple under the button.
 *
 * Uses the individual `scale` and `translate` properties, so it never fights a button's
 * own `transform`.
 */

export const PRESS_EVENT = 'quewd:press';
export type PressEventDetail = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

const PRESS_SELECTOR = 'button, [role="button"]';
/** Skip a press that would shrink a big surface (a full-width list row) by more than this many px. */
const MAX_SHRINK_PX = 10;
const MAX_SHRINK = 0.06;
const DROP_PX = 2;
const PRESS_MS = 70;
const SPRING_MS = 460;
const SPRING_EASING = 'cubic-bezier(.3, 1.9, .5, 1)';
/** A quick tap still shows the dip. */
const MIN_HOLD_MS = 90;
const VIBRATE_MS = 12;

/** The pressable ancestor of a pointer target, or null when it is disabled or opted out. */
export function pressTargetFor(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>(PRESS_SELECTOR);
  if (!el) return null;
  if (el instanceof HTMLButtonElement && el.disabled) return null;
  if (el.getAttribute('aria-disabled') === 'true') return null;
  if (el.closest('[data-no-press]')) return null;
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
  animate: (
    el: HTMLElement,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions
  ) => Animation | null;
  now: () => number;
  later: (fn: () => void, ms: number) => void;
};

export function installPressFeedback(
  doc: Document = document,
  env: PressEnv = defaultEnv(doc)
): () => void {
  const win = doc.defaultView ?? window;
  const held = new Map<
    HTMLElement,
    { at: number; scale: number; anim: Animation | null }
  >();

  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = pressTargetFor(e.target);
    if (!el) return;
    const box = el.getBoundingClientRect();
    env.vibrate ? env.vibrate(VIBRATE_MS) : env.tapSwitch();
    win.dispatchEvent(
      new CustomEvent<PressEventDetail>(PRESS_EVENT, {
        detail: {
          left: box.left,
          top: box.top,
          right: box.right,
          bottom: box.bottom,
        },
      })
    );
    if (env.prefersReducedMotion()) return;
    const scale = pressScale(box.width, box.height);
    const anim = env.animate(
      el,
      [
        { scale: '1', translate: '0 0' },
        { scale: String(scale), translate: `0 ${DROP_PX}px` },
      ],
      { duration: PRESS_MS, easing: 'ease-out', fill: 'forwards' }
    );
    held.set(el, { at: env.now(), scale, anim });
  };

  const release = () => {
    for (const [el, state] of held) {
      held.delete(el);
      env.later(
        () => {
          state.anim?.cancel();
          env.animate(
            el,
            [
              { scale: String(state.scale), translate: `0 ${DROP_PX}px` },
              { scale: '1', translate: '0 0' },
            ],
            { duration: SPRING_MS, easing: SPRING_EASING }
          );
        },
        Math.max(0, MIN_HOLD_MS - (env.now() - state.at))
      );
    }
  };

  doc.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  doc.addEventListener('pointerup', release, { capture: true, passive: true });
  doc.addEventListener('pointercancel', release, {
    capture: true,
    passive: true,
  });
  win.addEventListener('blur', release);
  return () => {
    doc.removeEventListener('pointerdown', onDown, { capture: true });
    doc.removeEventListener('pointerup', release, { capture: true });
    doc.removeEventListener('pointercancel', release, { capture: true });
    win.removeEventListener('blur', release);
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
        doc.body.append(tap);
      }
      tap.click();
    },
    prefersReducedMotion: () =>
      win.matchMedia('(prefers-reduced-motion: reduce)').matches,
    animate: (el, keyframes, options) =>
      typeof el.animate === 'function' ? el.animate(keyframes, options) : null,
    now: () => win.performance.now(),
    later: (fn, ms) => {
      win.setTimeout(fn, ms);
    },
  };
}
