import { expect, test } from '@playwright/test';

// Must not break: the real task card shows the legacy clock. A dated card's
// bottom row is the plain date, the ticking DD:HH:MM:SS clock, then •••; a
// card with no due date reads "No due date" and "Waiting on order
// requirements"; no due line under the title. The person row is avatar + name.
// Desktop and phone.
const NOW = Date.UTC(2026, 11, 19, 14, 20);
const SHOTS = process.env.TASK_CARD_SHOTS;

for (const mobile of [false, true]) {
  test.describe(mobile ? 'phone' : 'desktop', () => {
    test.use({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
      hasTouch: mobile,
      isMobile: mobile,
    });
    test('cards show the legacy clock row', async ({ page }) => {
      await page.clock.setFixedTime(NOW);
      await page.routeWebSocket('**', (socket) => socket.close());
      await page.goto('/src/features/tasks-view/browser-test/task-cards.html');
      const grid = page.getByRole('grid', { name: 'Task cards' });
      await expect(grid).toBeVisible({ timeout: 30000 });
      const card = (name: string) => grid.getByRole('row', { name });
      const due = (name: string) => card(name).locator('.quew-card-row-due');

      // Headings stay.
      expect(
        (await grid.locator('.quew-group-title').allInnerTexts()).map(
          (text) => text.split('\n')[0]
        )
      ).toEqual([
        'Overdue',
        'Due in the next 24 hours',
        'Due in the next 2\u20135 days',
        'No due date',
      ]);

      // Dated: plain date left, clock right, then •••.
      await expect(due('Cut 30s UGC ad, v2')).toContainText(
        'Dec 21 at 1:50 PM'
      );
      await expect(due('Cut 30s UGC ad, v2').locator('.quew-clock')).toHaveText(
        '01:23:30:00'
      );
      await expect(
        due('Color pass on product demo').locator('.quew-clock')
      ).toHaveAttribute('data-urgent', 'true');
      await expect(
        due('Fix captions on reel 4').locator('.quew-clock')
      ).toHaveText('+00:05:30:00');
      await expect(
        due('Thumbnail set for launch').locator('.quew-clock')
      ).toHaveText('In review');
      await expect(
        due('Cut 30s UGC ad, v2').locator('.quew-card-more')
      ).toBeVisible();
      // No calendar icon or caret beside the date.
      await expect(
        due('Cut 30s UGC ad, v2').locator('.quew-card-due svg:visible')
      ).toHaveCount(0);

      // No due date: the date's picker reads "No due date" (no icon) and the
      // clock's place reads "Waiting on order requirements"; no due subtitle.
      for (const name of ['How we use tasks at Quewd', 'Intro to tasks']) {
        const picker = due(name).getByRole('button', { name: /due date/i });
        await expect(picker).toBeVisible();
        await expect(picker.getByText('No due date')).toBeVisible();
        await expect(picker.locator('svg:visible')).toHaveCount(0);
        await expect(due(name).locator('.quew-clock')).toHaveText(
          'Waiting on order requirements'
        );
        await expect(card(name)).not.toContainText('No due date set');
        // The waiting note reads in full (never "requireme..."). On a phone
        // it takes its own line under "No due date", with ••• staying on the
        // date's line at the right; on desktop all three share one line.
        const box = (selector: string) =>
          due(name)
            .locator(selector)
            .first()
            .evaluate((el) => {
              const r = el.getBoundingClientRect();
              return {
                top: Math.round(r.top),
                bottom: Math.round(r.bottom),
                right: Math.round(r.right),
                clipped: el.scrollWidth > el.clientWidth + 1,
              };
            });
        const note = await box('.quew-clock');
        const date = await box('.quew-card-due');
        const more = await box('.quew-card-more');
        const row = await box(':scope');
        expect(note.clipped).toBe(false);
        expect(Math.abs(more.right - row.right)).toBeLessThanOrEqual(1);
        if (mobile) {
          expect(note.top).toBeGreaterThanOrEqual(date.bottom - 1);
          expect(more.top).toBeLessThan(note.top);
        } else {
          expect(Math.abs(note.top - date.top)).toBeLessThanOrEqual(4);
          expect(Math.abs(more.top - date.top)).toBeLessThanOrEqual(4);
        }
      }
      // The person row: avatar and name, no property icon, no caret, no
      // "Assignees"; with no one assigned it names the creator.
      for (const [name, who] of [
        ['Cut 30s UGC ad, v2', 'mara.lopez'],
        ['Intro to tasks', 'sam.ortiz'],
      ]) {
        const person = card(name).locator('.quew-card-person');
        await expect(person).toContainText(who);
        // The empty picker's "Assignees" label never shows (the pill keeps a
        // screen-reader-only "Assignees:" prefix).
        const seen = await person.evaluate((el) => {
          const copy = el.cloneNode(true) as HTMLElement;
          for (const sr of copy.querySelectorAll('.sr-only')) sr.remove();
          return copy.textContent ?? '';
        });
        expect(seen).not.toContain('Assignees');
        // Only the avatar's own picture: no property or empty-value icon.
        await expect(person.locator('svg:visible')).toHaveCount(0);
      }
      await expect(grid).not.toContainText(/Due tomorrow|Due today|Was due/);
      await expect(grid).not.toContainText(/\b(High|Medium|Low|Urgent)\b/);

      if (SHOTS) {
        // The app shell pins the page height: grow the window to the list
        // (twice: the taller window can move the list).
        for (let pass = 0; pass < 2; pass++) {
          const bottom = await page.evaluate(
            () => document.documentElement.scrollHeight
          );
          const listBottom = await grid.evaluate(
            (el) => el.getBoundingClientRect().bottom + 40
          );
          await page.setViewportSize({
            width: mobile ? 390 : 1440,
            height: Math.ceil(Math.max(listBottom, pass ? 0 : bottom)),
          });
          await page.waitForTimeout(300);
        }
        await page.screenshot({
          path: `${SHOTS}/cards-${mobile ? 390 : 1440}.png`,
        });
      }
    });

    test('task page: clock, or waiting on order requirements', async ({
      page,
    }) => {
      await page.clock.setFixedTime(NOW);
      await page.routeWebSocket('**', (socket) => socket.close());
      await page.goto(
        '/src/features/tasks-view/browser-test/task-cards.html?page'
      );
      const dated = page.getByRole('region', {
        name: 'Task page: Cut 30s UGC ad, v2',
      });
      const undated = page.getByRole('region', {
        name: 'Task page: How we use tasks at Quewd',
      });
      await expect(dated).toBeVisible({ timeout: 30000 });
      await expect(dated.locator('.quew-clock')).toContainText('01');
      await expect(dated.locator('.quew-clock-unit')).toHaveCount(4);
      await expect(undated.locator('.task-page-head-date')).toHaveText(
        'No due date'
      );
      await expect(undated.locator('.quew-clock')).toHaveText(
        'Waiting on order requirements'
      );
      if (SHOTS) {
        await page.screenshot({
          path: `${SHOTS}/task-page-${mobile ? 390 : 1440}.png`,
        });
      }
    });
  });
}
