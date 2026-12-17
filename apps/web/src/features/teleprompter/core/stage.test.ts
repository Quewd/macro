import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from './settings';
import {
  fitStage,
  lineAt,
  movePosition,
  rowHeight,
  type StageLayout,
  textWindow,
} from './stage';

const small: StageLayout = {
  tops: [0, 100, 300],
  heights: [100, 200, 100],
  end: 300,
};
const large: StageLayout = {
  tops: [0, 200, 800],
  heights: [200, 600, 200],
  end: 900,
};

it('fits the whole page into any box', () => {
  expect(fitStage(1920, 1080)).toBe(1);
  expect(fitStage(960, 1080)).toBe(0.5);
  expect(fitStage(1920, 270)).toBe(0.25);
});

it('finds the line at a position', () => {
  expect([0, 99, 100, 299, 5000].map((at) => lineAt(small, at))).toEqual([
    0, 0, 1, 1, 2,
  ]);
  expect(lineAt({ tops: [], heights: [], end: 0 }, 10)).toBe(0);
});

it('keeps the same words on the reading line when the text size changes', () => {
  expect(movePosition(small, large, 200)).toBe(500);
  expect(movePosition(large, small, 500)).toBe(200);
  expect(movePosition(small, large, 300)).toBe(800);
});

it('starts over when the script became shorter than the place it was at', () => {
  const one: StageLayout = { tops: [0], heights: [100], end: 0 };
  expect(movePosition(small, one, 300)).toBe(0);
});

it('draws the numbers the way they look in the pictures sent', () => {
  // 74 pt, 86 % across, 66 % down on a 1920 × 1080 prompter.
  const view = textWindow(DEFAULT_SETTINGS);
  expect(view.side).toBeCloseTo(660, 0);
  expect(view.top).toBeCloseTo(285, 0);
  expect(rowHeight(DEFAULT_SETTINGS)).toBeCloseTo(85, 0);
});

it('moves the reading row from the bottom of the window to its top', () => {
  const at = (readingPosition: number) =>
    textWindow({ ...DEFAULT_SETTINGS, readingPosition });
  expect(at(0).reading).toBeCloseTo((at(0).height - at(0).row) * 0.75);
  // The middle preset is the middle of the window.
  expect(at(33).reading).toBeCloseTo((at(33).height - at(33).row) / 2, -1);
  expect(at(100).reading).toBe(0);
});
