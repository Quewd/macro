import { expect, test } from '@playwright/test';

// Must not break: the real task card is the legacy.quewd.com list card
// (legacy QuewTaskCard variant "stack"). A dated card counts down to its due
// date ("1d | 23h | 30m", red inside 12 hours, "+" once late); a card with no
// due date and no order shows no clock and no waiting words (empty bar, no
// marker); one whose order lacks its requirements says "Waiting on order
// requirements".
// Person row avatar + name; status line over the title; time bar. Desktop
// 1440 and phone 390.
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
    test('cards are the legacy list card', async ({ page }) => {
      // A clock the test moves: it stands still at NOW until runFor.
      await page.clock.install({ time: NOW - 1000 });
      await page.clock.pauseAt(NOW);
      await page.routeWebSocket('**', (socket) => socket.close());
      await page.goto('/src/features/tasks-view/browser-test/task-cards.html');
      const grid = page.getByRole('grid', { name: 'Task cards' });
      await expect(grid).toBeVisible({ timeout: 30000 });
      const card = (name: string) =>
        grid.getByRole('row', { name }).locator('.quew-card');
      const clock = (name: string) => card(name).locator('.quew-card-clock');
      // What the status line shows (its screen-reader "Due Date:" prefix
      // left out).
      const status = (name: string) =>
        expect.poll(() =>
          card(name)
            .locator('.quew-card-due .list-property-cell')
            .evaluate((el) => {
              const copy = el.cloneNode(true) as HTMLElement;
              for (const sr of copy.querySelectorAll('.sr-only')) sr.remove();
              return (copy.textContent ?? '').trim();
            })
        );

      // Headings stay, No due date last.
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

      // Legacy geometry: 134 tall, radius 28, right column 190 (132 phone).
      const geometry = await card('Cut 30s UGC ad, v2').evaluate((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const timer = el
          .querySelector('.quew-card-timer')
          ?.getBoundingClientRect();
        return {
          height: Math.round(r.height),
          width: Math.round(r.width),
          radius: cs.borderTopLeftRadius,
          timer: Math.round(timer?.width ?? 0),
        };
      });
      expect(geometry.height).toBe(134);
      expect(geometry.radius).toBe('28px');
      expect(geometry.timer).toBe(mobile ? 132 : 190);
      if (!mobile) expect(geometry.width).toBe(640);

      // Status line words (legacy quew-card-status.ts) over the title.
      await status('Fix captions on reel 4').toBe('Late');
      await status('Color pass on product demo').toBe('Not started');
      await status('Cut 30s UGC ad, v2').toBe('Due Monday, 1:50 PM');
      await status('Thumbnail set for launch').toBe('Delivered');
      await status('Brand intro, final cut').toBe('Completed Dec 19, 12:20 PM');
      await expect(
        card('Cut 30s UGC ad, v2').locator('.quew-card-title')
      ).toHaveText('Cut 30s UGC ad, v2');
      // The status line opens the due date's picker.
      await expect(
        card('Cut 30s UGC ad, v2').getByRole('button', { name: /due date/i })
      ).toBeVisible();

      // The clock: legacy compactMinutes.
      await expect(clock('Cut 30s UGC ad, v2')).toHaveText('1d23h30m');
      await expect(
        clock('Cut 30s UGC ad, v2').locator('.quew-countdown-urgent')
      ).toHaveCount(0);
      await expect(clock('Color pass on product demo')).toHaveText('0d5h0m');
      await expect(
        clock('Color pass on product demo').locator('.quew-countdown-urgent')
      ).toHaveCount(1);
      await expect(clock('Fix captions on reel 4')).toHaveText('+0d5h30m');
      await expect(
        clock('Fix captions on reel 4').locator('[data-overdue="true"]')
      ).toHaveCount(1);
      // Media (legacy generationThumbnailUrl): a 68px rounded picture at the
      // top right in place of the clock; cards without media keep the clock.
      const media = card('Thumbnail set for launch').locator(
        '[data-testid="quew-card-media"]'
      );
      await expect(media.locator('img')).toBeVisible();
      await expect(
        card('Thumbnail set for launch').locator('.quew-card-clock')
      ).toHaveCount(0);
      const mediaBox = await media.evaluate((el) => {
        // Inside the card's border: the card's 16px padding.
        const r = el.getBoundingClientRect();
        const card = el.closest('.quew-card') as HTMLElement;
        const c = card.getBoundingClientRect();
        return {
          w: Math.round(r.width),
          h: Math.round(r.height),
          radius: getComputedStyle(el).borderTopLeftRadius,
          top: Math.round(r.top - c.top - card.clientTop),
          right: Math.round(c.right - r.right - card.clientLeft),
        };
      });
      expect(mediaBox).toEqual({
        w: 68,
        h: 68,
        radius: '12px',
        top: 16,
        right: 16,
      });
      // The first picture among the linked files: the PDF linked before the
      // still is skipped.
      await expect(media.locator('img')).toHaveAttribute(
        'src',
        /^data:image\/svg/
      );
      // A linked video shows its first frame in the same slot.
      const teaser = card('Launch teaser, first cut');
      await expect(
        teaser.locator('[data-testid="quew-card-media"] video')
      ).toBeVisible();
      await expect
        .poll(() =>
          teaser
            .locator('video')
            .evaluate((v: HTMLVideoElement) => v.readyState >= 2)
        )
        .toBe(true);
      await expect(teaser.locator('.quew-card-clock')).toHaveCount(0);
      // A linked picture that fails to load gives the clock back.
      await expect(clock('Color pass on product demo')).toBeVisible();
      await expect(grid.locator('[data-testid="quew-card-media"]')).toHaveCount(
        2
      );
      // Completed: legacy's "Complete" at the clock's size, green; full bar.
      const complete = clock('Brand intro, final cut').locator(
        '[data-state="complete"]'
      );
      await expect(complete).toHaveText('Complete');
      expect(
        await complete.evaluate((el) => {
          const cs = getComputedStyle(el);
          return [cs.fontSize, cs.fontWeight];
        })
      ).toEqual([mobile ? '14px' : '16px', '600']);
      await expect(
        card('Brand intro, final cut').locator('.quew-bar')
      ).toHaveAttribute('data-tone', 'success');

      // The clock runs: a minute later it reads a minute less.
      await page.clock.runFor(60_000);
      await expect(clock('Cut 30s UGC ad, v2')).toHaveText('1d23h29m');
      await expect(clock('Fix captions on reel 4')).toHaveText('+0d5h31m');

      // The time bar: logo, fill, marker, track.
      const bar = (name: string) => card(name).locator('.quew-bar');
      await expect(bar('Cut 30s UGC ad, v2')).toHaveAttribute(
        'data-tone',
        'active'
      );
      await expect(
        bar('Cut 30s UGC ad, v2').locator('.quew-bar-marker')
      ).toHaveCount(1);
      await expect(bar('Fix captions on reel 4')).toHaveAttribute(
        'data-tone',
        'destructive'
      );

      // No due date and no order: nothing in the clock's place (no
      // "Waiting on order requirements"); empty bar with no marker.
      for (const name of ['How we use tasks at Quewd', 'Intro to tasks']) {
        await expect(clock(name)).toHaveText('');
        await expect(card(name)).not.toContainText(
          'Waiting on order requirements'
        );
        await expect(clock(name).locator('[role="timer"]')).toHaveCount(0);
        await status(name).toBe('Not started');
        await expect(bar(name).locator('.quew-bar-fill')).toHaveCount(0);
        await expect(bar(name).locator('.quew-bar-marker')).toHaveCount(0);
      }

      // An order still missing its requirements says so, read in full and
      // inside the card; no clock, empty bar with no marker.
      const awaiting = 'Logo reveal order';
      await expect(clock(awaiting)).toHaveText('Waiting on order requirements');
      await expect(clock(awaiting).locator('[role="timer"]')).toHaveCount(0);
      await expect(bar(awaiting).locator('.quew-bar-fill')).toHaveCount(0);
      await expect(bar(awaiting).locator('.quew-bar-marker')).toHaveCount(0);
      const fits = await clock(awaiting).evaluate((el) => {
        const note = el.firstElementChild as HTMLElement;
        const r = note.getBoundingClientRect();
        const c = el.closest('.quew-card')?.getBoundingClientRect();
        return (
          note.scrollWidth <= note.clientWidth + 1 &&
          c !== undefined &&
          r.bottom <= c.bottom &&
          r.right <= c.right
        );
      });
      expect(fits).toBe(true);

      // The status line opens the due date picker (a tap on phones).
      const picker = card('Cut 30s UGC ad, v2').getByRole('button', {
        name: /due date/i,
      });
      if (mobile) await picker.tap();
      else await picker.click();
      // Let the menu or sheet animate in on real time.
      await page.clock.resume();
      // Desktop: the date menu with its due times; phone: the date sheet.
      await expect(
        mobile
          ? // The phone sheet sets aria-hidden on <body> while open (an
            // existing sheet issue, outside the cards), so find it by role.
            page.locator('[role=dialog]').filter({ hasText: 'Due Date' })
          : page.getByRole('listbox', { name: 'Due times' })
      ).toBeVisible();
      // Close it without a change (Cancel on the phone sheet).
      if (mobile)
        await page
          .locator('[role=dialog]')
          .getByRole('button', { name: 'Cancel', includeHidden: true })
          .click();
      else await page.keyboard.press('Escape');
      await expect(page.locator('[role=dialog], [role=menu]')).toHaveCount(0);
      // Pointer off the cards (no hover lift or note in the shots).
      if (!mobile) await page.mouse.move(5, 5);
      await page.evaluate(() =>
        (document.activeElement as HTMLElement)?.blur()
      );
      await page.waitForTimeout(400);

      // Nothing from the Fiverr card: no thumbnail, no caps pill, no •••.
      await expect(grid.locator('.quew-card-thumb')).toHaveCount(0);
      await expect(grid.locator('.quew-card-pill')).toHaveCount(0);
      await expect(grid.locator('.quew-card-more')).toHaveCount(0);

      // The person row: avatar and name, no property icon, no caret, no
      // "Assignees"; with no one assigned it names the creator.
      for (const [name, who] of [
        ['Cut 30s UGC ad, v2', 'mara.lopez'],
        ['Intro to tasks', 'sam.ortiz'],
      ]) {
        const person = card(name).locator('.quew-card-person');
        await expect(person).toContainText(who);
        const seen = await person.evaluate((el) => {
          const copy = el.cloneNode(true) as HTMLElement;
          for (const sr of copy.querySelectorAll('.sr-only')) sr.remove();
          return copy.textContent ?? '';
        });
        expect(seen).not.toContain('Assignees');
        await expect(person.locator('svg:visible')).toHaveCount(0);
      }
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

    test('task page: clock, or nothing with no due date', async ({ page }) => {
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
      await expect(undated.locator('.quew-clock')).toHaveCount(0);
      await expect(undated).not.toContainText('Waiting on order requirements');
      const awaitingPage = page.getByRole('region', {
        name: 'Task page: Logo reveal order',
      });
      await expect(awaitingPage.locator('.quew-clock')).toHaveText(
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
