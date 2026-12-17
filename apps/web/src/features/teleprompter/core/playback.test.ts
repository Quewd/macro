import { expect, it } from 'vitest';
import {
  countdownAt,
  glideOffset,
  type Playback,
  positionAt,
  remainingMs,
  stepPosition,
  stopPosition,
} from './playback';

const playing: Playback = { position: 100, playing: true, at: 10_000 };

it('moves the same distance in every frame', () => {
  const velocity = 52;
  const frames = Array.from({ length: 600 }, (_, frame) =>
    positionAt(playing, velocity, 1e6, 10_000 + (frame * 1000) / 60)
  );
  const steps = frames.slice(1).map((at, index) => at - frames[index]);
  for (const step of steps) expect(step).toBeCloseTo(velocity / 60, 6);
});

it('holds still while paused and at the end', () => {
  const paused = { ...playing, playing: false };
  expect(positionAt(paused, 50, 1000, 99_000)).toBe(100);
  expect(positionAt(playing, 50, 150, 99_000)).toBe(150);
});

it('counts down before it moves', () => {
  const counting = { ...playing, at: 13_000 };
  expect(
    [10_000, 10_001, 12_000, 12_999, 13_000].map((now) =>
      countdownAt(counting, now)
    )
  ).toEqual([3, 3, 1, 1, 0]);
  expect(positionAt(counting, 50, 1000, 12_999)).toBe(100);
  expect(positionAt(counting, 50, 1000, 14_000)).toBe(150);
  expect(countdownAt({ ...counting, playing: false }, 10_000)).toBe(0);
});

it('tells the time left, countdown included', () => {
  const counting = { ...playing, at: 13_000 };
  expect(remainingMs(counting, 50, 200, 10_000)).toBe(5000);
  expect(remainingMs(playing, 50, 200, 11_000)).toBe(1000);
  expect(remainingMs(playing, 50, 200, 99_000)).toBe(0);
  expect(remainingMs(playing, 0, 200, 10_000)).toBe(Number.POSITIVE_INFINITY);
});

it('glides to a jump from where it was, without overshooting', () => {
  expect(glideOffset(400, 0)).toBe(400);
  const path = Array.from({ length: 120 }, (_, frame) =>
    glideOffset(400, (frame * 1000) / 60)
  );
  expect(path.every((left) => left >= 0)).toBe(true);
  expect(path.every((left, i) => i === 0 || left <= path[i - 1])).toBe(true);
  expect(path.at(-1)).toBe(0);
});

const step = (position: number, direction: -1 | 1, chapterTops: number[]) =>
  stepPosition({ chapterTops, position, direction, rowHeight: 100, end: 2000 });

it('steps between chapters', () => {
  const tops = [0, 500, 1200];
  expect(step(0, 1, tops)).toBe(500);
  expect(step(500, 1, tops)).toBe(1200);
  expect(step(1300, 1, tops)).toBe(2000);
  // Inside a chapter, back is its first row; on that row, the one before.
  expect(step(900, -1, tops)).toBe(500);
  expect(step(550, -1, tops)).toBe(0);
  expect(step(0, -1, tops)).toBe(0);
});

it('steps a few rows when there are no chapters', () => {
  expect(step(1000, 1, [])).toBe(1500);
  expect(step(1000, -1, [])).toBe(500);
  expect(step(100, -1, [])).toBe(0);
  expect(step(1900, 1, [])).toBe(2000);
});

it('stops at the next chapter only when chapters don’t follow by themselves', () => {
  const tops = [0, 500, 1200];
  expect(stopPosition(tops, 0, 2000, true)).toBe(2000);
  expect(stopPosition(tops, 0, 2000, false)).toBe(500);
  expect(stopPosition(tops, 500, 2000, false)).toBe(1200);
  expect(stopPosition(tops, 1300, 2000, false)).toBe(2000);
});
