import type { VolumeLevel } from './volume';

/** One bar every this many CSS pixels: a 3px capsule and its gap. */
export const WAVE_PITCH = 5.5;
export const WAVE_BAR_WIDTH = 3;
/** A silent bar is a dot this tall, so the line never breaks. */
export const WAVE_MIN_BAR = 3;

export type WaveBar = {
  /** Centre of the bar, from the left edge. */
  x: number;
  /** Full height, centred on the middle line. */
  height: number;
  /** 0 at the far left (oldest), 1 at the newest bar. */
  age: number;
};

/**
 * A gentle lift (power 0.85): a quiet word still moves the bars, while loud
 * and soft syllables keep clearly different heights. A stronger lift pins
 * ordinary speech at full height and the wave stops reading as a voice.
 */
export function shapeLevel(level: VolumeLevel): number {
  const clamped = Math.min(1, Math.max(0, level));
  return clamped ** 0.85;
}

/**
 * Where to draw each bar for a strip `width` by `height`. `progress` (0..1) is
 * how far the strip has slid since the newest level arrived: the newest bar
 * enters from the right edge and grows to its height as it does, so the strip
 * moves every frame instead of jumping once per level.
 */
export function waveBars(input: {
  levels: readonly VolumeLevel[];
  width: number;
  height: number;
  progress: number;
}): WaveBar[] {
  const { levels, width, height } = input;
  if (width <= 0 || height <= 0 || !levels.length) return [];
  const progress = Math.min(1, Math.max(0, input.progress));
  const slots = Math.ceil(width / WAVE_PITCH) + 1;
  const shown = levels.slice(-slots);
  const room = Math.max(0, height - WAVE_MIN_BAR);
  const right = width - WAVE_BAR_WIDTH / 2;
  const bars: WaveBar[] = [];
  for (let i = 0; i < shown.length; i++) {
    // 0 = newest.
    const back = shown.length - 1 - i;
    const x = right - back * WAVE_PITCH + (1 - progress) * WAVE_PITCH;
    if (x < -WAVE_BAR_WIDTH || x > width + WAVE_PITCH) continue;
    const grow = back === 0 ? easeOut(progress) : 1;
    bars.push({
      x,
      height: WAVE_MIN_BAR + room * shapeLevel(shown[i] ?? 0) * grow,
      age: Math.min(1, Math.max(0, x / width)),
    });
  }
  return bars;
}

function easeOut(t: number) {
  return 1 - (1 - t) ** 3;
}

