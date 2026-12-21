import { expect, type Page, test } from '@playwright/test';

// Must not break (Eric 12-20, "no High/Medium/Low"): the soup task list shows
// no Priority column, header or value, even for tasks that still carry a
// stored priority and a stored Priority sort; header and row cells line up.
const SHOTS = process.env.SOUP_TASK_COLUMNS_SHOTS;
const PRIORITY = /Priority|Urgent|High|Medium|Low\b/;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test.describe(device, () => {
    test.use({ viewport });
    test('no Priority column; columns line up; stored Priority sort is safe', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('/?sort=priority', { waitUntil: 'networkidle' });
      const list = page.getByTestId('soup-task-list');
      await expect(list).toContainText('Cut the promo to 30s');
      await page.waitForTimeout(500);
      await shot(page, `soup-task-list-${device}`);
      expect(await list.innerText()).not.toMatch(PRIORITY);
      expect(errors).toEqual([]);
      if (device === 'desktop') {
        // Header cells and each row's cells share the same grid tracks.
        const lefts = (selector: string) =>
          page.$$eval(selector, (cells) =>
            cells.map((c) => Math.round(c.getBoundingClientRect().left))
          );
        const header = page.locator('.task-grid-row').first();
        await expect(header).toContainText('Status');
        await expect(header).toContainText('Assignees');
        const headerStatus = await header
          .locator('[style*="grid-area: status"]')
          .evaluate((c) => Math.round(c.getBoundingClientRect().left));
        const rowStatus = await lefts(
          '[data-placement="status"], [style*="grid-area: status"]'
        );
        expect(
          rowStatus.every((left) => Math.abs(left - headerStatus) <= 1)
        ).toBe(true);
        // The header cell and all four rows.
        expect(rowStatus.length).toBe(5);
      }
    });
  });
}
