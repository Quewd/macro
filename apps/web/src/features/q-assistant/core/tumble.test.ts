import { expect, it } from 'vitest';
import { startTumble, stepTumble, tumbleMatrix } from './tumble';

/** A fixed sequence, so the axes it picks are known. */
const sequence = (values: number[]) => {
  let index = 0;
  return () => values[index++ % values.length];
};

it('turns the swirl a little every frame', () => {
  const start = startTumble(sequence([0.1, 0.7, 0.4, 0.9]));
  const next = stepTumble(start, 16, sequence([0.3]));
  expect(tumbleMatrix(next)).not.toBe(tumbleMatrix(start));
});

it('turns about a new random axis every few seconds, as a globe tumbling', () => {
  const random = sequence([0.1, 0.7, 0.4, 0.9, 0.2, 0.55, 0.8, 0.05]);
  let state = startTumble(random);
  const firstAxis = state.axis;
  for (let frame = 0; frame < 60 * 9; frame++)
    state = stepTumble(state, 1000 / 60, random);
  const dot =
    firstAxis[0] * state.axis[0] +
    firstAxis[1] * state.axis[1] +
    firstAxis[2] * state.axis[2];
  expect(Math.abs(dot)).toBeLessThan(0.99);
});

it('stays a pure rotation (no stretch) however long it runs', () => {
  const random = sequence([0.3, 0.6, 0.9, 0.1]);
  let state = startTumble(random);
  for (let frame = 0; frame < 5000; frame++)
    state = stepTumble(state, 16, random);
  const [w, x, y, z] = state.rotation;
  expect(Math.hypot(w, x, y, z)).toBeCloseTo(1, 6);
  expect(tumbleMatrix(state)).toMatch(/^matrix3d\(/);
});
