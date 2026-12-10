import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = '/src/components/view-shell/browser-test/sidebar-dots.html';
const shots = process.env.DOT_SHOTS;

test('every side-panel row dot sits at one x, one size, one per row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(fixture, { waitUntil: 'networkidle' });
  expect(errors).toEqual([]);

  const dots = page.locator('[data-view-sidebar-unread]');
  await expect(dots).toHaveCount(7);
  const rows = new Set<string>();
  const xs = new Set<number>();
  const sizes = new Set<string>();
  for (const dot of await dots.all()) {
    const box = (await dot.boundingBox())!;
    const panel = (await dot
      .locator('xpath=ancestor::aside[@data-panel]')
      .boundingBox())!;
    xs.add(Math.round((box.x - panel.x) * 10) / 10);
    sizes.add(`${box.width}x${box.height}`);
    const row = await dot.evaluate(
      (el) =>
        el
          .closest('[data-row],[data-agent-session-row]')
          ?.getAttribute('data-row') ??
        el
          .closest('[data-agent-session-row]')
          ?.getAttribute('data-agent-session-row') ??
        '?'
    );
    expect(rows.has(row)).toBe(false);
    rows.add(row);
  }
  console.log('dot x from panel edge', [...xs], 'sizes', [...sizes], 'rows', [
    ...rows,
  ]);
  expect(xs.size).toBe(1);
  expect(sizes.size).toBe(1);
  // No dot beside the time: the agent rows' trailing lane holds none.
  await expect(
    page.locator('[data-agent-status-indicator]:not(.animate-spin)')
  ).toHaveCount(0);

  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/panels-1440.png` });
  }
});
