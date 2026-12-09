import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const SHOTS = process.env.BROWSER_PANEL_SCREENSHOT_DIR;

async function shot(page: Page, name: string, project: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${project}-${name}.png`) });
}

async function box(page: Page, selector: string) {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) throw new Error(`${selector} is not rendered`);
  return found;
}

async function calls(page: Page) {
  return page.evaluate(() =>
    window.browserCalls.filter((call) => call.command !== 'place')
  );
}

/** Opens the panel on a page; the first load compiles the app's modules. */
async function open(page: Page, query = '') {
  await page.goto(
    `/panel.html?url=https://app.lojistic.com/dashboard${query}`,
    {
      waitUntil: 'commit',
    }
  );
  await expect(page.locator('[data-browser-tab]')).toHaveCount(1, {
    timeout: 60_000,
  });
}

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, 'The browser panel is a desktop split.');
});

test('the tabs sit at the very top and the address row right under them', async ({
  page,
}, info) => {
  await open(page);
  const panel = await box(page, '[aria-label="Browser panel"]');
  const tabs = await box(page, '[data-browser-tabs]');
  const controls = await box(page, '[data-browser-controls]');
  const content = await box(page, '[data-browser-page]');
  expect(tabs.y).toBe(panel.y);
  expect(controls.y).toBe(tabs.y + tabs.height);
  expect(content.y).toBe(controls.y + controls.height);
  expect(content.y + content.height).toBe(panel.y + panel.height);
  await expect(page.locator('[data-browser-tab]')).toHaveText(
    'app.lojistic.com'
  );
  await expect(page.locator('[data-browser-address]')).toHaveValue(
    'app.lojistic.com'
  );
  await shot(page, 'browser-panel', info.project.name);
});

test('"+" opens the launcher in a new tab, never a chat', async ({
  page,
}, info) => {
  await open(page);
  await page.locator('[data-browser-new-tab]').click();
  await expect(page.locator('[data-browser-tab]')).toHaveCount(2);
  await expect(
    page.getByPlaceholder('Search files or enter a URL')
  ).toBeFocused();
  // The first tab's native page steps aside for the launcher.
  const first = (await calls(page))[0];
  expect(await calls(page)).toContainEqual({ command: 'hide', id: first.id });
  await shot(page, 'browser-panel-new-tab', info.project.name);

  await page.keyboard.type('example.com');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-browser-tab]').nth(1)).toHaveText(
    'example.com'
  );
  expect(await calls(page)).toContainEqual(
    expect.objectContaining({ command: 'open', url: 'https://example.com/' })
  );
});

test('closing the last tab closes the panel and its page', async ({ page }) => {
  await open(page);
  const tab = page.locator('[data-browser-tab]');
  await tab.hover();
  await tab.getByRole('button', { name: 'Close tab' }).click();
  await expect(page.getByRole('status')).toHaveText('Panel closed');
  const [opened] = await calls(page);
  await expect
    .poll(() => calls(page))
    .toContainEqual({ command: 'close', id: opened.id });
});

test('docked in the right panel, the tab row is its top row and ends with its toggle', async ({
  page,
}, info) => {
  await open(page, '&docked');
  const panel = await box(page, '[aria-label="Browser panel"]');
  const tabs = await box(page, '[data-browser-tabs]');
  const controls = await box(page, '[data-browser-controls]');
  const toggle = await box(page, '[data-panel-toggle]');
  expect(tabs.y).toBe(panel.y);
  expect(tabs.height).toBe(48);
  expect(controls.y).toBe(tabs.y + tabs.height);
  expect(toggle.x + toggle.width).toBeGreaterThan(tabs.x + tabs.width - 24);
  await expect(page.getByRole('button', { name: 'Close browser' })).toHaveCount(
    0
  );
  await shot(page, 'browser-panel-docked', info.project.name);
});
