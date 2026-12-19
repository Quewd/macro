import { expect, test } from '@playwright/test';

const SHOTS = process.env.EXPLORE_SHOTS ?? 'test-results';
const PAGE = '/src/features/explore/browser-test/explore.html';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(PAGE);
  await expect(page.getByTestId('explore-home')).toBeVisible({
    timeout: 60000,
  });
});

test('shows the sections in the design order', async ({ page }) => {
  const order = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid^="explore-"]')]
      .map((el) => el.getAttribute('data-testid'))
      .filter((id) =>
        [
          'explore-top-row',
          'explore-ask-band',
          'explore-portfolio-shorts',
          'explore-talent-band',
          'explore-reviews',
          'explore-offers',
          'explore-logos',
          'explore-funnel',
          'explore-custom',
        ].includes(id ?? '')
      )
  );
  expect(order).toEqual([
    'explore-top-row',
    'explore-ask-band',
    'explore-portfolio-shorts',
    'explore-talent-band',
    'explore-reviews',
    'explore-offers',
    'explore-logos',
    'explore-funnel',
    'explore-custom',
  ]);
  await expect(page.getByTestId('explore-offer-poster')).toHaveCount(12);
});

test('the cell field shows behind the whole page', async ({ page }) => {
  // Nothing between the page and the field paints a colour.
  const painted = await page.evaluate(() => {
    const found: string[] = [];
    let el = document.querySelector('[data-testid="explore-home"]');
    while (el && el !== document.getElementById('root')) {
      const color = getComputedStyle(el).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)') found.push(`${el.className} ${color}`);
      el = el.parentElement;
    }
    return found;
  });
  expect(painted).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/explore-top-1440.png` });
  await page.getByTestId('explore-offers').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/explore-lower-1440.png` });
});

test('a video shows expand and Recreate under the mouse', async ({ page }) => {
  const tile = page.locator('.home-studio .video-tile').first();
  const layer = tile.locator('.tile-hover');
  await tile.scrollIntoViewIfNeeded();
  await page.mouse.move(2, 2);
  await expect(layer).toHaveCSS('opacity', '0');
  await tile.hover();
  await expect(layer).toHaveCSS('opacity', '1');
  await expect(tile.getByTestId('explore-tile-expand')).toBeVisible();
  // Recreate sits in the tile's bottom right corner.
  const box = (await tile.boundingBox())!;
  const recreate = (await tile
    .getByTestId('explore-tile-recreate')
    .boundingBox())!;
  expect(recreate.y).toBeGreaterThan(box.y + box.height - 60);
  expect(recreate.x + recreate.width).toBeGreaterThan(box.x + box.width - 20);
  await page.screenshot({ path: `${SHOTS}/explore-hover-1440.png` });
});

test('a click opens the video over the page, muted, and Escape returns', async ({
  page,
}) => {
  const tile = page.getByTestId('explore-portfolio-tile').first();
  await tile.scrollIntoViewIfNeeded();
  await tile.click({ position: { x: 60, y: 200 } });
  const viewer = page.getByTestId('public-video-viewer');
  await expect(viewer).toBeVisible();
  const player = page.getByTestId('public-video-player');
  await expect
    .poll(
      () => player.evaluate((v: HTMLVideoElement) => v.muted && !v.paused),
      {
        timeout: 30000,
      }
    )
    .toBe(true);
  await expect(page.getByTestId('explore-video-recreate')).toBeVisible();
  await expect(page.getByTestId('explore-video-share')).toBeVisible();
  // Every loop behind it rests.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [
            ...document.querySelectorAll<HTMLVideoElement>(
              '.explore-page video'
            ),
          ].filter((v) => !v.paused).length
      )
    )
    .toBe(0);
  await page.screenshot({ path: `${SHOTS}/explore-viewer-1440.png` });
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(page.getByTestId('explore-home')).toBeVisible();
});

test('a click on the front card opens that clip', async ({ page }) => {
  const stage = page.getByTestId('explore-hero-stage');
  await stage.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Next' }).click();
  const front = page.locator('.stage-card[data-front]');
  await expect(front).toHaveCount(1);
  await page.waitForTimeout(900);
  // A click that lands mid-shuffle only brings a card to the front.
  await expect(async () => {
    await front.click({ position: { x: 130, y: 300 }, timeout: 3000 });
    await expect(page.getByTestId('public-video-viewer')).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 30000 });
});

test('on a phone a tap opens the video', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto(PAGE);
  await expect(page.getByTestId('explore-home')).toBeVisible({
    timeout: 60000,
  });
  await page.screenshot({ path: `${SHOTS}/explore-top-390.png` });
  const tile = page.getByTestId('explore-portfolio-tile').first();
  await tile.scrollIntoViewIfNeeded();
  await tile.tap();
  await expect(page.getByTestId('public-video-viewer')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/explore-viewer-390.png` });
  await context.close();
});

test('loops are muted, play on screen, and wait off screen', async ({
  page,
}) => {
  const first = page.getByTestId('explore-top-card').first().locator('video');
  await first.scrollIntoViewIfNeeded();
  await expect
    .poll(() => first.evaluate((v: HTMLVideoElement) => !v.paused && v.muted), {
      timeout: 30000,
    })
    .toBe(true);
  const state = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLVideoElement>('.explore-home video')].map(
      (v) => ({
        muted: v.muted,
        loop: v.loop,
        poster: Boolean(v.poster),
        attached: Boolean(v.getAttribute('src')),
        below: v.getBoundingClientRect().top > window.innerHeight + 400,
      })
    )
  );
  for (const video of state) {
    expect(video.muted && video.loop).toBe(true);
    if (!video.below) expect(video.poster).toBe(true);
    if (video.below) expect(video.attached).toBe(false);
  }
  expect(state.some((v) => v.below)).toBe(true);

  // Posters far down the page are fetched when the reader gets there.
  const last = page.locator('.explore-home video').last();
  await last.scrollIntoViewIfNeeded();
  await expect.poll(() => last.getAttribute('poster')).toBeTruthy();
});

// Site audit 12-18: the home links lead only to pages V2 has.
test('the home links open real V2 pages', async ({ page }) => {
  await expect(page.getByTestId('explore-ask-connect')).toHaveCount(0);
  await expect(page.getByTestId('explore-ask-prompt')).toHaveCount(0);
  await expect(page.getByTestId('explore-custom-action')).toHaveAttribute(
    'href',
    /\/support$/
  );
  await expect(page.getByTestId('explore-more')).toHaveAttribute(
    'href',
    /\/portfolio$/
  );
});

test('a section just below the fold has its posters before it is reached', async ({
  page,
}) => {
  await expect(page.getByTestId('explore-offers')).toBeAttached();
  // Scroll so that a section without posters yet starts 400px below the fold.
  const index = await page.evaluate(() => {
    const scroller = document.querySelector('[data-explore-scroll]');
    const videos = [...document.querySelectorAll('.explore-home video')];
    const at = videos.findIndex((v) => !v.getAttribute('poster'));
    const section = videos[at]?.closest('section');
    if (!scroller || !section) return -1;
    scroller.scrollTop +=
      section.getBoundingClientRect().top - window.innerHeight - 400;
    return at;
  });
  expect(index).toBeGreaterThanOrEqual(0);
  const video = page.locator('.explore-home video').nth(index);
  await expect.poll(() => video.getAttribute('poster')).toBeTruthy();
  const top = await video.evaluate(
    (v) => v.closest('section')?.getBoundingClientRect().top ?? 0
  );
  expect(top).toBeGreaterThan(page.viewportSize()?.height ?? 0);
});
