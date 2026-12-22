import { expect, type Page, test } from '@playwright/test';

// Every Integrations tab is on screen at phone width, with no scroll arrows,
// and a switch that is on is one of the Quewd brand blues, in both themes.
const SIZES = [
  { name: 'desktop', width: 1440, height: 900, theme: 'dark' },
  { name: 'phone', width: 390, height: 844, theme: 'dark' },
  { name: 'desktop light', width: 1440, height: 900, theme: 'light' },
  { name: 'phone light', width: 390, height: 844, theme: 'light' },
];
// --quewd-brand-deep, -azure, -cyan and -light (index.css).
const BRAND_BLUES = [
  'rgb(7, 104, 217)',
  'rgb(8, 157, 239)',
  'rgb(25, 194, 255)',
  'rgb(47, 210, 248)',
];

async function open(page: Page, theme: string) {
  await page.routeWebSocket('**', (socket) => socket.close());
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (
      url.hostname !== 'localhost' ||
      url.pathname.startsWith('/__macro_dev/')
    ) {
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.goto(
    `/src/features/settings/connections/browser-test/plugins-tabs.html?theme=${theme}`
  );
  await expect(page.getByRole('tab', { name: /Prompts/ })).toBeAttached({
    timeout: 180_000,
  });
}

for (const size of SIZES) {
  test(`all tabs reachable and toggle blue: ${size.name}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await open(page, size.theme);
    const width = size.width;
    for (const name of ['Plugins', 'Apps', 'MCPs', 'Skills', 'Prompts']) {
      const tab = page.getByRole('tab', { name: new RegExp(`^${name}`) });
      const box = await tab.boundingBox();
      expect(box, name).not.toBeNull();
      expect(box!.x, `${name} left`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${name} right`).toBeLessThanOrEqual(width);
    }
    await expect(page.getByRole('button', { name: /scroll/i })).toHaveCount(0);
    const track = await page
      .getByTestId('toggle-on')
      .locator('.rounded-full[data-checked]')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(BRAND_BLUES).toContain(track);
    await page.screenshot({
      path: info.outputPath(`plugins-tabs-${size.width}-${size.theme}-on.png`),
    });
    await page.getByRole('tab', { name: /^Prompts/ }).click();
    await expect(page.getByTestId('prompts-panel')).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`plugins-tabs-${size.width}-${size.theme}.png`),
    });
  });
}
