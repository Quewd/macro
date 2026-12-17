import type { StageLayout } from './stage';

/**
 * Where the script is, as a starting point and a time. Each window works out
 * the position for the frame it draws, so nothing is sent per frame and the
 * windows can't drift apart.
 */
export interface Playback {
  /** Stage pixels scrolled at `at`. */
  position: number;
  playing: boolean;
  /**
   * Wall clock milliseconds. In the future while a countdown runs: the text
   * holds still until then.
   */
  at: number;
}

export const AT_START: Playback = { position: 0, playing: false, at: 0 };

export function positionAt(
  playback: Playback,
  velocity: number,
  end: number,
  now: number
): number {
  const seconds = playback.playing ? Math.max(0, now - playback.at) / 1000 : 0;
  return Math.min(Math.max(0, end), playback.position + velocity * seconds);
}

/** Whole seconds left of a countdown; 0 when none runs. */
export function countdownAt(playback: Playback, now: number): number {
  if (!playback.playing) return 0;
  return Math.max(0, Math.ceil((playback.at - now) / 1000));
}

/** Milliseconds until the script runs out, countdown included. */
export function remainingMs(
  playback: Playback,
  velocity: number,
  end: number,
  now: number
): number {
  if (velocity <= 0) return Number.POSITIVE_INFINITY;
  const left = end - positionAt(playback, velocity, end, now);
  const wait = playback.playing ? Math.max(0, playback.at - now) : 0;
  return wait + (Math.max(0, left) / velocity) * 1000;
}

/** How fast a jump settles; about half a second. */
const GLIDE_RATE = 12;
const SETTLED_PX = 0.1;

/**
 * What is left, `ms` after a jump, of the distance it jumped: the text glides
 * to its new place from a standing start instead of snapping there.
 */
export function glideOffset(distance: number, ms: number): number {
  const t = (GLIDE_RATE * Math.max(0, ms)) / 1000;
  const left = distance * (1 + t) * Math.exp(-t);
  return Math.abs(left) < SETTLED_PX ? 0 : left;
}

/** Rows a step moves when the script has no chapters. */
const STEP_ROWS = 5;
/** Further into a chapter than this, back returns to its first row. */
const BACK_TO_TOP_ROWS = 1.5;

/** Where back (-1) or forward (1) goes from `position`. */
export function stepPosition(args: {
  chapterTops: number[];
  position: number;
  direction: -1 | 1;
  rowHeight: number;
  end: number;
}): number {
  const { chapterTops, position, direction, rowHeight, end } = args;
  const clamp = (value: number) => Math.min(end, Math.max(0, value));
  if (chapterTops.length === 0)
    return clamp(position + direction * STEP_ROWS * rowHeight);
  if (direction === 1)
    return clamp(chapterTops.find((top) => top > position + 1) ?? end);
  const before = chapterTops.filter((top) => top <= position + 1);
  const current = before.at(-1) ?? 0;
  const inside = position - current > BACK_TO_TOP_ROWS * rowHeight;
  return clamp(inside ? current : (before.at(-2) ?? 0));
}

/**
 * Where the scroll stops by itself: the end of the script, or, when chapters
 * don't follow on by themselves, the start of the next chapter.
 */
export function stopPosition(
  chapterTops: number[],
  position: number,
  end: number,
  autoChapter: boolean
): number {
  if (autoChapter) return end;
  return chapterTops.find((top) => top > position + 1) ?? end;
}

export const topsOf = (layout: StageLayout, lines: number[]) =>
  lines.map((line) => layout.tops[line] ?? 0);
