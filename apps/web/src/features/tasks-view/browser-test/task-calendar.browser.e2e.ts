import { expect, test } from '@playwright/test';

const SHOTS = process.env.TASK_CALENDAR_SHOTS_DIR;

// Must not break: the month title reads in full on the narrowest phones,
// and stays on the toolbar row where there is room.
for (const width of [360, 390, 1280]) {
  test.describe(`${width} wide`, () => {
    test.setTimeout(180_000);
    test.use({
      viewport: { width, height: 800 },
      hasTouch: width < 400,
      isMobile: width < 400,
    });
    test('the month title is never cut off', async ({ page }) => {
      await page.routeWebSocket('**', (socket) => socket.close());
      await page.goto(
        '/src/features/tasks-view/browser-test/task-calendar.html?period=month&anchor=2026-12-15&today=2026-12-15',
        { timeout: 120_000 }
      );
      const title = page.getByRole('heading', { name: 'December 2026' });
      await expect(title).toBeVisible({ timeout: 30000 });
      const fits = await title.evaluate(
        (node) => node.scrollWidth <= node.clientWidth
      );
      expect(fits).toBe(true);
      const today = page.getByRole('button', { name: 'Today' });
      const sameRow =
        Math.abs(
          ((await title.boundingBox())?.y ?? 0) -
            ((await today.boundingBox())?.y ?? 0)
        ) < 8;
      expect(sameRow).toBe(width >= 400);
      if (SHOTS)
        await page.screenshot({ path: `${SHOTS}/calendar-${width}.png` });
    });
  });
}
