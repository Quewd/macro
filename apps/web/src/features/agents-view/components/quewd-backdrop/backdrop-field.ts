/**
 * Pure maths and painting for the Home backdrop: a grid of faint grey cells that drift
 * like soft noise, are nearly empty behind the centre column, glow Quewd blue near the
 * pointer, and ripple outward from a pressed button. No DOM, no timers.
 */

/** Cells are 8 px squares on an 11 px pitch (3 px gaps). */
export const PITCH = 11;
export const CELL = 8;

/** Seven opacity steps of 4/255, each with its own grey / periwinkle-grey tint. */
const LEVEL_RGBA: readonly (readonly [number, number, number, number])[] = [
  [191, 191, 191, 4],
  [159, 159, 191, 8],
  [170, 170, 170, 12],
  [159, 159, 175, 16],
  [166, 166, 179, 20],
  [159, 159, 181, 24],
  [164, 164, 182, 28],
];
export const LEVEL_COUNT = LEVEL_RGBA.length;
const LEVEL_FILL = LEVEL_RGBA.map(
  ([r, g, b, a]) => `rgba(${r},${g},${b},${a / 255})`
);
/** Opacity of a grey level (index 1..7), 0 for an empty cell. */
export const levelAlpha = (level: number): number =>
  level > 0 ? LEVEL_RGBA[level - 1][3] / 255 : 0;

/** Noise thresholds per level, tuned so the share of cells at each level matches the reference. */
const THRESH = [0.3, 0.69, 0.765, 0.815, 0.86, 0.9, 0.93] as const;
export const PARALLAX = 0.35;
const NOISE_SCALE = 0.036 * 6;
const TIME_SPEED = 0.12;
const CENTRE_DARKEN = 0.4;

/** Quewd brand blue ramp: #0768D9, #089DEF, #19C2FF. */
const RAMP = [
  [7, 104, 217],
  [8, 157, 239],
  [25, 194, 255],
] as const;
export const GLOW_BANDS = 8;
export const GLOW_MAX_ALPHA = 0.22;
const GLOW_MIN_ALPHA = 0.05;
export const POINTER_RADIUS = 170;
/** Cells that are empty at rest light up at this share inside a glow. */
const OFF_CELL_SHARE = 0.55;
export const RING_WIDTH = 64;

export const GLOW_ALPHA: readonly number[] = Array.from(
  { length: GLOW_BANDS },
  (_, b) =>
    GLOW_MIN_ALPHA + (GLOW_MAX_ALPHA - GLOW_MIN_ALPHA) * ((b + 1) / GLOW_BANDS)
);
const GLOW_FILL: readonly string[] = Array.from(
  { length: GLOW_BANDS },
  (_, b) => {
    const t = (b + 1) / GLOW_BANDS;
    const u = t * 2;
    const i = u < 1 ? 0 : 1;
    const f = u < 1 ? u : u - 1;
    const c = RAMP[i].map((v, k) => Math.round(v + (RAMP[i + 1][k] - v) * f));
    return `rgba(${c[0]},${c[1]},${c[2]},${GLOW_ALPHA[b].toFixed(3)})`;
  }
);

export const BUTTON_RIPPLE = {
  durationMs: 700,
  maxRadius: 220,
  amplitude: 0.45,
};
export const SPACE_RIPPLE = {
  durationMs: 550,
  maxRadius: 120,
  amplitude: 0.35,
};

export function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smooth 3D value noise in 0..1. */
export function valueNoise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const fz = smooth(z - zi);
  const layer = (zz: number) =>
    lerp(
      lerp(hash3(xi, yi, zz), hash3(xi + 1, yi, zz), fx),
      lerp(hash3(xi, yi + 1, zz), hash3(xi + 1, yi + 1, zz), fx),
      fy
    );
  return lerp(layer(zi), layer(zi + 1), fz);
}

/** 1 at the edges, ~0.04 across a wide centre band so text sits on near-empty background. */
export function centreFade(u: number): number {
  const d = Math.abs(u - 0.47);
  const s = Math.min(1, Math.max(0, (d - 0.17) / 0.13));
  return 0.04 + 0.96 * smooth(s);
}

/** Grey level 0 (empty) to 7 for a noise value that already includes the centre darkening. */
export function levelForValue(v: number): number {
  if (v < THRESH[0]) return 0;
  let level = 1;
  for (let k = 1; k < THRESH.length; k++) if (v >= THRESH[k]) level = k + 1;
  return level;
}

export function columnFades(
  cols: number,
  width: number
): Float32Array<ArrayBuffer> {
  const fades = new Float32Array(cols);
  for (let c = 0; c < cols; c++)
    fades[c] = centreFade(((c + 0.5) * PITCH) / width);
  return fades;
}

/** Fills `levels` (row-major, `cols` wide) for one moment in time. */
export function computeLevels(
  levels: Uint8Array,
  cols: number,
  rows: number,
  fades: Float32Array,
  timeSeconds: number,
  rowShift: number
): void {
  const z = timeSeconds * TIME_SPEED;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v =
        valueNoise3(c * NOISE_SCALE, (r + rowShift) * NOISE_SCALE, z) -
        (1 - fades[c]) * CENTRE_DARKEN;
      levels[r * cols + c] = levelForValue(v);
    }
  }
}

export type PointerState = { x: number; y: number; strength: number };
export type ActiveRipple = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  radius: number;
  strength: number;
};

/** 0..1 glow of a cell centre at (dx, dy) from the pointer. */
export function pointerGlow(dx: number, dy: number, strength: number): number {
  if (strength <= 0.001) return 0;
  if (dx <= -POINTER_RADIUS || dx >= POINTER_RADIUS) return 0;
  if (dy <= -POINTER_RADIUS || dy >= POINTER_RADIUS) return 0;
  const d = Math.hypot(dx, dy);
  if (d >= POINTER_RADIUS) return 0;
  return Math.pow(1 - d / POINTER_RADIUS, 1.5) * strength;
}

/** 0..1 glow of a cell centre from one expanding ring that leaves the button's outline. */
export function rippleGlow(cx: number, cy: number, q: ActiveRipple): number {
  const reach = q.radius + RING_WIDTH;
  if (cx < q.left - reach || cx > q.right + reach) return 0;
  if (cy < q.top - reach || cy > q.bottom + reach) return 0;
  const dx = cx < q.left ? q.left - cx : cx > q.right ? cx - q.right : 0;
  const dy = cy < q.top ? q.top - cy : cy > q.bottom ? cy - q.bottom : 0;
  const ring = 1 - Math.abs(Math.hypot(dx, dy) - q.radius) / RING_WIDTH;
  return ring > 0 ? Math.pow(ring, 1.3) * q.strength : 0;
}

/** Blue band 0..7 for a glow, or -1 when the grey cell should stay as it is. */
export function glowBand(glow: number, level: number): number {
  if (glow <= 0.02) return -1;
  const g = level === 0 ? glow * OFF_CELL_SHARE : glow;
  if (g <= 0.02) return -1;
  const band = Math.min(
    GLOW_BANDS - 1,
    Math.floor(Math.min(1, g * 1.25) * GLOW_BANDS)
  );
  return GLOW_ALPHA[band] > levelAlpha(level) ? band : -1;
}

/** Cell positions grouped by fill: indices 1..7 are grey levels, 8.. are blue bands. */
export type Buckets = number[][];

export function bucketCells(opts: {
  levels: Uint8Array;
  cols: number;
  rows: number;
  /** Vertical scroll offset in px, 0 <= offset < PITCH. */
  offset: number;
  pointer: PointerState | null;
  ripples: readonly ActiveRipple[];
}): Buckets {
  const { levels, cols, rows, offset, pointer, ripples } = opts;
  const buckets: Buckets = Array.from({ length: 8 + GLOW_BANDS }, () => []);
  for (let r = 0; r < rows; r++) {
    const y = r * PITCH - offset;
    const cy = y + CELL / 2;
    for (let c = 0; c < cols; c++) {
      const level = levels[r * cols + c];
      const x = c * PITCH;
      const cx = x + CELL / 2;
      let glow = pointer
        ? pointerGlow(cx - pointer.x, cy - pointer.y, pointer.strength)
        : 0;
      for (const q of ripples) {
        const v = rippleGlow(cx, cy, q);
        if (v > glow) glow = v;
      }
      if (glow > 0) {
        const band = glowBand(glow, level);
        if (band >= 0) {
          buckets[8 + band].push(x, y);
          continue;
        }
      }
      if (level > 0) buckets[level].push(x, y);
    }
  }
  return buckets;
}

export type PaintTarget = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'rect' | 'fill' | 'clearRect' | 'setTransform'
> & { fillStyle: string | CanvasGradient | CanvasPattern };

/** Clears the canvas and fills each bucket with one path. */
export function paintBuckets(
  ctx: PaintTarget,
  buckets: Buckets,
  width: number,
  height: number,
  dpr: number
): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  for (let i = 1; i < buckets.length; i++) {
    const cells = buckets[i];
    if (cells.length === 0) continue;
    ctx.fillStyle = i < 8 ? LEVEL_FILL[i - 1] : GLOW_FILL[i - 8];
    ctx.beginPath();
    for (let k = 0; k < cells.length; k += 2)
      ctx.rect(cells[k], cells[k + 1], CELL, CELL);
    ctx.fill();
  }
}
