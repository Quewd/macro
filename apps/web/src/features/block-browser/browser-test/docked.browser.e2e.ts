import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const SHOTS = process.env.BROWSER_PANEL_SCREENSHOT_DIR;

async function shot(page: Page, name: string, project: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${project}-${name}.png`) });
}

const panel = (page: Page) => page.locator('[data-right-panel]');

test.setTimeout(240_000);

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, 'The docked right panel is a desktop layout.');
});

test('the open right panel is never empty: it opens on the launcher, "+" adds one, Agent chat opens a chat', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/docked.html', { waitUntil: 'commit' });
  await expect(panel(page)).toBeVisible({ timeout: 180_000 });

  // Opened with nothing in it yet, the panel shows the launcher.
  // Hidden tabs stay mounted; the shown one is the active tab's.
  const launcher = panel(page).locator('[data-new-tab-launcher]:visible');
  await expect(launcher).toBeVisible({ timeout: 60_000 });
  await expect(
    launcher.getByPlaceholder('Search files or enter a URL')
  ).toBeVisible();
  await shot(page, 'right-panel-open', info.project.name);

  // "+" adds a tab that shows the launcher, never a blank page or a chat.
  await panel(page).locator('[data-browser-new-tab]').click();
  await expect(panel(page).locator('[data-browser-tab]')).toHaveCount(2);
  await expect(launcher).toHaveCount(1);
  await expect(launcher).toBeVisible();
  await shot(page, 'right-panel-plus-tab', info.project.name);
  expect(await page.evaluate(() => window.panelOpenedSplits)).toEqual([]);

  // Agent chat opens a new chat with the picked agent beside the panel.
  await launcher.getByRole('button', { name: 'Agent chat' }).click();
  await page.getByRole('menuitem', { name: 'Codex' }).click();
  const opened = await page.evaluate(() => window.panelOpenedSplits);
  expect(opened).toContainEqual(
    expect.objectContaining({
      id: 'agents',
      params: expect.objectContaining({ composerAgentId: 'bot-codex' }),
    })
  );
});
