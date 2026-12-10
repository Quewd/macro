import {
  type ActiveRipple,
  BUTTON_RIPPLE,
  bucketCells,
  columnFades,
  computeLevels,
  PARALLAX,
  type PaintTarget,
  PITCH,
  paintBuckets,
  SPACE_RIPPLE,
} from './backdrop-field';

/** Everything the controller needs from the outside world, so tests can drive it deterministically. */
export type BackdropEnv = {
  requestFrame: (cb: (now: number) => void) => number;
  cancelFrame: (id: number) => void;
  /** Wall time in ms, matching the timestamps passed to frame callbacks. */
  now: () => number;
  prefersReducedMotion: () => boolean;
  tabHidden: () => boolean;
  /** The light theme paints nothing: the cells are tuned for the dark panel. */
  lightTheme: () => boolean;
};

export type BackdropCanvas = {
  getContext: (
    id: '2d'
  ) =>
    | (PaintTarget & { setTransform: CanvasRenderingContext2D['setTransform'] })
    | null;
  width: number;
  height: number;
};

export type PressRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/** 30 fps ceiling; the grey field itself only changes at 10 Hz. */
const FRAME_MS = 1000 / 30;
const BASE_MS = 100;
const POINTER_EASE_MS = 220;
const MAX_RIPPLES = 6;

type Ripple = PressRect & { startedAt: number; kind: PressKind };
export type PressKind = 'button' | 'space';

export type Backdrop = {
  /** Size in CSS px; call on mount and on every resize. */
  resize: (width: number, height: number, dpr: number) => void;
  /** Pointer in canvas CSS px, or null when it left. */
  setPointer: (point: { x: number; y: number } | null) => void;
  setScrollTop: (px: number) => void;
  /** A button was pressed; rect is in canvas CSS px. */
  addRipple: (rect: PressRect, kind: PressKind) => void;
  /** Re-read visibility, reduced motion and theme. */
  refresh: () => void;
  dispose: () => void;
  /** Cost of the last painted frame in ms, for proof. */
  lastFrameMs: () => number;
  isRunning: () => boolean;
};

export function createBackdrop(
  canvas: BackdropCanvas,
  env: BackdropEnv
): Backdrop {
  const ctx = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let dpr = 1;
  let cols = 0;
  let rows = 0;
  let levels = new Uint8Array(0);
  let fades: Float32Array = new Float32Array(0);
  let scrollTop = 0;
  let baseAt = Number.NEGATIVE_INFINITY;
  let frameAt = Number.NEGATIVE_INFINITY;
  let raf = 0;
  let running = false;
  let disposed = false;
  let dirty = true;
  let stillQueued = false;
  let frameMs = 0;
  let pointer: { x: number; y: number } | null = null;
  let pointerOn = false;
  let strength = 0;
  const ripples: Ripple[] = [];

  const rowShift = () => Math.floor((scrollTop * PARALLAX) / PITCH);
  const offset = () => scrollTop * PARALLAX - rowShift() * PITCH;

  function activeRipples(now: number): ActiveRipple[] {
    const out: ActiveRipple[] = [];
    for (let i = ripples.length - 1; i >= 0; i--) {
      const spec = ripples[i].kind === 'space' ? SPACE_RIPPLE : BUTTON_RIPPLE;
      const age = (now - ripples[i].startedAt) / spec.durationMs;
      if (age >= 1) {
        ripples.splice(i, 1);
        continue;
      }
      const eased = 1 - (1 - age) ** 3;
      out.push({
        left: ripples[i].left,
        right: ripples[i].right,
        top: ripples[i].top,
        bottom: ripples[i].bottom,
        radius: spec.maxRadius * eased,
        strength: spec.amplitude * (1 - age) ** 1.5,
      });
    }
    return out;
  }

  function paint(now: number) {
    if (!ctx || width === 0) return;
    const started = env.now();
    if (now - baseAt >= BASE_MS || baseAt === Number.NEGATIVE_INFINITY) {
      computeLevels(levels, cols, rows, fades, now / 1000, rowShift());
      baseAt = now;
    }
    const buckets = bucketCells({
      levels,
      cols,
      rows,
      offset: offset(),
      pointer:
        pointer && strength > 0.001
          ? { x: pointer.x, y: pointer.y, strength }
          : null,
      ripples: activeRipples(now),
    });
    paintBuckets(ctx, buckets, width, height, dpr);
    dirty = false;
    frameMs = frameMs * 0.9 + (env.now() - started) * 0.1;
  }

  function tick(now: number) {
    if (!running) return;
    raf = env.requestFrame(tick);
    if (now - frameAt < FRAME_MS) return;
    const dt = Math.min(100, now - frameAt);
    frameAt = now;
    const target = pointerOn ? 1 : 0;
    const eased =
      strength + (target - strength) * Math.min(1, dt / POINTER_EASE_MS);
    strength = Math.abs(target - eased) < 0.002 ? target : eased;
    const fieldMoved = now - baseAt >= BASE_MS;
    // Draw only when something on screen can change: the field every 100 ms, the glow, a ripple.
    if (dirty || fieldMoved || strength > 0.001 || ripples.length > 0)
      paint(now);
  }

  function stop() {
    running = false;
    stillQueued = false;
    env.cancelFrame(raf);
  }

  /** Without the loop (reduced motion): repaint the frozen field at most once per frame. */
  function paintStill() {
    if (stillQueued || disposed || width === 0 || env.lightTheme()) return;
    stillQueued = true;
    raf = env.requestFrame(() => {
      stillQueued = false;
      if (!disposed && !running) paint(0);
    });
  }

  function still() {
    stop();
    if (ctx && width > 0 && !env.lightTheme()) {
      baseAt = Number.NEGATIVE_INFINITY;
      computeLevels(levels, cols, rows, fades, 0, rowShift());
      baseAt = 0;
      paint(0);
    }
  }

  function refresh() {
    if (disposed) return;
    if (env.lightTheme()) {
      stop();
      if (ctx) ctx.clearRect(0, 0, width, height);
      return;
    }
    if (env.tabHidden()) return stop();
    if (env.prefersReducedMotion()) return still();
    if (!running && width > 0) {
      running = true;
      frameAt = Number.NEGATIVE_INFINITY;
      dirty = true;
      raf = env.requestFrame(tick);
    }
  }

  return {
    resize(w, h, ratio) {
      if (disposed) return;
      width = w;
      height = h;
      dpr = Math.max(1, ratio);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      cols = Math.ceil(w / PITCH) + 1;
      rows = Math.ceil(h / PITCH) + 2;
      levels = new Uint8Array(cols * rows);
      fades = columnFades(cols, Math.max(1, w));
      baseAt = Number.NEGATIVE_INFINITY;
      dirty = true;
      if (running) {
        // Resizing clears the canvas; repaint now so a keyboard opening never flashes blank.
        paint(env.now());
        return;
      }
      refresh();
    },
    setPointer(point) {
      // On release the glow stays where the finger was and fades out over ~220 ms.
      if (point) pointer = point;
      pointerOn = point !== null;
      if (running || width === 0 || env.lightTheme()) return;
      // No animation loop (reduced motion): show the glow, or clear it, as one still frame.
      strength = pointerOn ? 1 : 0;
      paintStill();
    },
    setScrollTop(px) {
      scrollTop = Math.max(0, px);
      baseAt = Number.NEGATIVE_INFINITY;
      dirty = true;
      if (!running) paintStill();
    },
    addRipple(rect, kind) {
      if (!running || disposed) return; // reduced motion, hidden tab or light theme: no animation
      if (ripples.length >= MAX_RIPPLES) ripples.shift();
      ripples.push({ ...rect, startedAt: env.now(), kind });
    },
    refresh,
    dispose() {
      disposed = true;
      stop();
      ripples.length = 0;
    },
    lastFrameMs: () => Number(frameMs.toFixed(2)),
    isRunning: () => running,
  };
}
