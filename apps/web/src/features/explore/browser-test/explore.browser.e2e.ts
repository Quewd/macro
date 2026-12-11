import { expect, test } from '@playwright/test';

const PAGE = '/src/features/explore/browser-test/explore.html';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  await expect(page.getByTestId('explore-home')).toBeVisible({
    timeout: 60000,
  });
});

test('shows the live sections in the live order', async ({ page }) => {
  const order = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="explore-"]')]
      .map((el) => el.getAttribute('data-testid'))
      .filter((id) =>
        [
          'explore-top-row',
          'explore-services',
          'explore-ask-band',
          'explore-portfolio-shorts',
          'explore-talent-band',
          'explore-reviews',
          'explore-offers',
          'explore-portfolio-content',
          'explore-custom',
        ].includes(id ?? '')
      )
  );
  expect(order).toEqual([
    'explore-top-row',
    'explore-services',
    'explore-ask-band',
    'explore-portfolio-shorts',
    'explore-talent-band',
    'explore-reviews',
    'explore-offers',
    'explore-portfolio-content',
    'explore-custom',
  ]);
  await expect(page.getByTestId('explore-top-card')).toHaveCount(6);
  await expect(page.getByTestId('explore-service-card')).toHaveCount(6);
  await expect(page.getByTestId('explore-offer-poster')).toHaveCount(12);
});

test('every link opens a live quewd.com page', async ({ page }) => {
  const hrefs = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="explore-home"] a')].map(
      (a) => a.getAttribute('href') ?? ''
    )
  );
  expect(hrefs.length).toBeGreaterThan(50);
  for (const href of hrefs) expect(href).toMatch(/^https:\/\/quewd\.com\/./);
});

test('loops are muted, play on screen, and wait off screen', async ({
  page,
}) => {
  const first = page.getByTestId('explore-top-card').first().locator('video');
  await expect
    .poll(() => first.evaluate((v: HTMLVideoElement) => !v.paused && v.muted), {
      timeout: 30000,
    })
    .toBe(true);
  const state = await page.evaluate(() =>
    [...document.querySelectorAll('video')].map((v) => ({
      muted: v.muted,
      loop: v.loop,
      poster: Boolean(v.poster),
      attached: Boolean(v.getAttribute('src')),
      below: v.getBoundingClientRect().top > window.innerHeight + 400,
    }))
  );
  for (const video of state) {
    expect(video.muted && video.loop && video.poster).toBe(true);
    if (video.below) expect(video.attached).toBe(false);
  }
  expect(state.some((v) => v.below)).toBe(true);
});

test('Ask prompts and Message us send their words to Q', async ({ page }) => {
  await page.getByTestId('explore-ask-prompt').first().click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-asked',
    'Order a spokesperson video from Quewd for me.'
  );
  await page.getByTestId('explore-custom-action').click();
  await expect(page.locator('body')).toHaveAttribute(
    'data-asked',
    /custom video project/
  );
});
