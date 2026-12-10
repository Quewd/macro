import { describe, expect, it } from 'vitest';
import { fitToPane } from './pane-fit';

describe('fitToPane', () => {
  it('stretches a canvas from a narrow centred column out to the whole pane', () => {
    const pane = { left: 417, top: 0, width: 1023, height: 900 };
    const column = { left: 569, top: 318, width: 720, height: 244 };
    expect(fitToPane(pane, column)).toEqual({
      left: -152,
      top: -318,
      width: 1023,
      height: 900,
    });
  });

  it('follows the pane when the content scrolls under it', () => {
    const pane = { left: 0, top: 0, width: 390, height: 844 };
    const scrolled = { left: 24, top: 266 - 120, width: 342, height: 79 };
    expect(fitToPane(pane, scrolled).top).toBe(-146);
  });

  it('never returns a negative size', () => {
    expect(
      fitToPane(
        { left: 0, top: 0, width: -5, height: -1 },
        { left: 0, top: 0, width: 0, height: 0 }
      )
    ).toMatchObject({ width: 0, height: 0 });
  });
});
