/**
 * The q. swirl's tumble: it turns slowly about an axis that drifts, every few
 * seconds, toward a new random one, so it rolls like a globe rather than
 * spinning flat. Kept as a unit quaternion so it never stretches.
 */

type Vec3 = readonly [number, number, number];
type Quaternion = readonly [number, number, number, number];

export type TumbleState = {
  /** The swirl's orientation (w, x, y, z). */
  rotation: Quaternion;
  /** The axis it turns about now. */
  axis: Vec3;
  /** The axis it is easing toward. */
  target: Vec3;
  /** Milliseconds until it picks a new target. */
  untilNext: number;
};

/** Degrees per second: slow, a globe rather than a fan. */
const SPEED = 28;
/** How long the axis takes to ease most of the way to its target. */
const EASE_MS = 1800;

const normalize = (v: Vec3): Vec3 => {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
};

/** A random direction, leaning off the view axis so the face keeps showing. */
const randomAxis = (random: () => number): Vec3 =>
  normalize([random() * 2 - 1, random() * 2 - 1, (random() * 2 - 1) * 0.6]);

const nextInterval = (random: () => number) => 3500 + random() * 3500;

const multiply = (a: Quaternion, b: Quaternion): Quaternion => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];

const unit = (q: Quaternion): Quaternion => {
  const length = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
};

export function startTumble(random: () => number = Math.random): TumbleState {
  const axis = randomAxis(random);
  return {
    rotation: [1, 0, 0, 0],
    axis,
    target: randomAxis(random),
    untilNext: nextInterval(random),
  };
}

export function stepTumble(
  state: TumbleState,
  deltaMs: number,
  random: () => number = Math.random
): TumbleState {
  const ease = 1 - Math.exp(-deltaMs / EASE_MS);
  const axis = normalize([
    state.axis[0] + (state.target[0] - state.axis[0]) * ease,
    state.axis[1] + (state.target[1] - state.axis[1]) * ease,
    state.axis[2] + (state.target[2] - state.axis[2]) * ease,
  ]);
  const half = ((SPEED * deltaMs) / 1000 / 2) * (Math.PI / 180);
  const sin = Math.sin(half);
  const turn: Quaternion = [
    Math.cos(half),
    axis[0] * sin,
    axis[1] * sin,
    axis[2] * sin,
  ];
  const untilNext = state.untilNext - deltaMs;
  const repick = untilNext <= 0;
  return {
    rotation: unit(multiply(turn, state.rotation)),
    axis,
    target: repick ? randomAxis(random) : state.target,
    untilNext: repick ? nextInterval(random) : untilNext,
  };
}

/** The orientation as a CSS transform. */
export function tumbleMatrix(state: TumbleState): string {
  const [w, x, y, z] = state.rotation;
  // Column-major, as matrix3d reads it.
  const m = [
    1 - 2 * (y * y + z * z),
    2 * (x * y + w * z),
    2 * (x * z - w * y),
    0,
    2 * (x * y - w * z),
    1 - 2 * (x * x + z * z),
    2 * (y * z + w * x),
    0,
    2 * (x * z + w * y),
    2 * (y * z - w * x),
    1 - 2 * (x * x + y * y),
    0,
    0,
    0,
    0,
    1,
  ];
  return `matrix3d(${m.map((value) => Number(value.toFixed(6))).join(',')})`;
}
