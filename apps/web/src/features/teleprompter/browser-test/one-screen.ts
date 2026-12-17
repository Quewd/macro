import { expect, type Page } from '@playwright/test';

/**
 * The camera, the script and the controls are all on screen at once: each in
 * view, big enough to use, none over another, and no tabs to hop between.
 */
export async function expectOneScreen(page: Page) {
  await expect(page.getByRole('tab')).toHaveCount(0);
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  const parts = [
    { locator: page.getByTestId('camera-view'), width: 150, height: 120 },
    {
      locator: page.getByTestId('script-text').first(),
      width: 200,
      height: 30,
    },
    { locator: page.getByTestId('controls'), width: 250, height: 200 },
    { locator: page.getByTestId('prompter-toggle'), width: 30, height: 30 },
  ];
  const boxes: { x: number; y: number; width: number; height: number }[] = [];
  for (const part of parts) {
    await expect(part.locator).toBeInViewport();
    const box = await part.locator.boundingBox();
    if (!box) throw new Error('not drawn');
    expect(box.width).toBeGreaterThanOrEqual(part.width);
    expect(box.height).toBeGreaterThanOrEqual(part.height);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
    expect(box.y + Math.min(box.height, part.height)).toBeLessThanOrEqual(
      size.height
    );
    // Nothing lies on top of it.
    const uncovered = await part.locator.evaluate((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      const top = document.elementFromPoint(
        x + width / 2,
        y + Math.min(height, 40) / 2
      );
      return node.contains(top);
    });
    expect(uncovered).toBe(true);
    boxes.push(box);
  }
  boxes.forEach((a, index) => {
    for (const b of boxes.slice(index + 1)) {
      const apart =
        a.x + a.width <= b.x + 1 ||
        b.x + b.width <= a.x + 1 ||
        a.y + a.height <= b.y + 1 ||
        b.y + b.height <= a.y + 1;
      expect(apart).toBe(true);
    }
  });
}
