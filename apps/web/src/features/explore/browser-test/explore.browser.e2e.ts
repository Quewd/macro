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
    'explore-offers',
    'explore-portfolio-content',
    'explore-custom',
  ]);
  await expect(page.getByTestId('explore-top-card')).toHaveCount(6);
  await expect(page.getByTestId('explore-service-card')).toHaveCount(6);
  await expect(page.getByTestId('explore-offer-poster')).toHaveCount(12);
});

test('every link opens a live quewd.com page that answers', async ({
  page,
  request,
}) => {
  const hrefs = await page.evaluate(() => [
    ...new Set(
      [...document.querySelectorAll('[data-testid="explore-home"] a')].map(
        (a) => a.getAttribute('href') ?? ''
      )
    ),
  ]);
  expect(hrefs.length).toBeGreaterThan(30);
  for (const href of hrefs) {
    expect(href).toMatch(/^https:\/\/quewd\.com\/./);
    // A page that redirects must stay on quewd.com (a signed-out page may
    // send the viewer to sign in there); a dead or off-site answer fails.
    const response = await request.get(href, { maxRedirects: 0 });
    const status = response.status();
    const location = response.headers().location ?? '';
    expect(status, href).toBeLessThan(400);
    if (status >= 300)
      expect(new URL(location, href).origin, `${href} -> ${location}`).toBe(
        'https://quewd.com'
      );
  }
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

test('Ask prompts open Quewd MCP and Message us opens Messages', async ({
  page,
}) => {
  const prompts = page.getByTestId('explore-ask-prompt');
  await expect(prompts).toHaveCount(8);
  for (const href of await prompts.evaluateAll((links) =>
    links.map((link) => link.getAttribute('href'))
  ))
    expect(href).toBe('https://quewd.com/connect#presets');
  await expect(page.getByTestId('explore-custom-action')).toHaveAttribute(
    'href',
    'https://quewd.com/messages'
  );
});
