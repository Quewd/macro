import { readFileSync, statSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const FIXTURE_URL = '/src/features/drive-view/browser-test/drive-redesign.html';
const MEDIA = process.env.THUMB_MEDIA_DIR ?? '';
const SHOTS = process.env.THUMB_SHOTS_DIR ?? '';
const PHOTO = `${MEDIA}/photo.png`;
const CLIP = `${MEDIA}/clip.webm`;

/** Answers the file-location lookup with a signed-style URL, and serves that
 * URL's bytes with Range support, recording what was actually fetched. */
async function serveMedia(page: Page) {
  const served = {
    clipBytes: 0,
    clipRequests: 0,
    locationCalls: [] as string[],
  };
  await page.route('**/documents/*/location_v3*', async (route) => {
    const id =
      new URL(route.request().url()).pathname.match(
        /documents\/([^/]+)\//
      )?.[1] ?? '';
    served.locationCalls.push(id);
    const file = id === 'doc-thumb-clip' ? 'clip.webm' : 'photo.png';
    const expires = Math.floor(Date.now() / 1000) + 3600;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        type: 'presignedUrl',
        presignedUrl: `${new URL(page.url()).origin}/__media/${file}?Expires=${expires}&Signature=x`,
      }),
    });
  });
  await page.route('**/__media/**', async (route) => {
    const isClip = route.request().url().includes('clip.webm');
    const path = isClip ? CLIP : PHOTO;
    const size = statSync(path).size;
    const type = isClip ? 'video/webm' : 'image/png';
    const range = route
      .request()
      .headers()
      .range?.match(/bytes=(\d+)-(\d*)/);
    const start = range ? Number(range[1]) : 0;
    // A store may answer an open-ended range with less than the rest; the
    // browser then asks again only for what it still needs.
    const end = Math.min(
      range?.[2] ? Number(range[2]) : size - 1,
      start + 512 * 1024 - 1,
      size - 1
    );
    const body = readFileSync(path).subarray(start, end + 1);
    if (isClip) {
      served.clipBytes += body.length;
      served.clipRequests += 1;
    }
    await route.fulfill({
      status: range ? 206 : 200,
      headers: {
        'content-type': type,
        'accept-ranges': 'bytes',
        'access-control-allow-origin': '*',
        ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
      },
      body,
    });
  });
  return served;
}

const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(500); // let the fade-in finish
  return SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : undefined;
};

/** Starts the page in Grid view through the saved preference. */
async function startInGrid(page: Page) {
  await page.addInitScript(() =>
    window.localStorage.setItem('macro:pref:drive:view-mode', '"grid"')
  );
}

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.addInitScript(() => window.localStorage.clear());
});

test('desktop Grid cards show the real picture and a video frame, and fetch only part of the video', async ({
  page,
}) => {
  const served = await serveMedia(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await startInGrid(page);
  await page.goto(FIXTURE_URL);
  await page.getByTestId('drive-category-projects').click({ timeout: 30_000 });

  const photo = page.locator('[data-drive-card-id="doc-thumb-photo"]');
  const clip = page.locator('[data-drive-card-id="doc-thumb-clip"]');
  await expect(photo.locator('[data-drive-thumbnail="ready"]')).toBeVisible({
    timeout: 20_000,
  });
  await expect(clip.locator('[data-drive-thumbnail="ready"]')).toBeVisible({
    timeout: 20_000,
  });

  const imgOk = await photo
    .locator('img')
    .evaluate((img: HTMLImageElement) => img.naturalWidth > 0);
  expect(imgOk).toBe(true);
  // The canvas holds a drawn frame, not a blank: it has more than one colour.
  const frameHasPicture = await clip
    .locator('canvas')
    .evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d');
      if (!ctx || canvas.width === 0) return false;
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const seen = new Set<number>();
      for (let i = 0; i < data.length; i += 4 * 97)
        seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      return seen.size > 8;
    });
  expect(frameHasPicture).toBe(true);
  // Never the whole video to draw one tile.
  expect(served.clipBytes).toBeLessThan(statSync(CLIP).size * 0.5);
  // One lookup per document, however often the tile re-renders.
  expect(
    served.locationCalls.filter((id) => id === 'doc-thumb-clip')
  ).toHaveLength(1);
  await shot(page, 'desktop-grid');
});

test('a file with no usable URL keeps the glyph', async ({ page }) => {
  await page.route('**/documents/*/location_v3*', (route) =>
    route.fulfill({ status: 403, contentType: 'application/json', body: '{}' })
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await startInGrid(page);
  await page.goto(FIXTURE_URL);
  await page.getByTestId('drive-category-projects').click({ timeout: 30_000 });
  const photo = page.locator('[data-drive-card-id="doc-thumb-photo"]');
  await expect(photo.locator('[data-drive-thumbnail="failed"]')).toBeVisible({
    timeout: 20_000,
  });
  await expect(photo.locator('img')).toHaveCount(0);
  await expect(photo.getByText('PNG', { exact: true })).toBeVisible();
});

test.describe('phone width', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('phone Grid cards show the real picture and a video frame', async ({
    page,
  }) => {
    await serveMedia(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await startInGrid(page);
    await page.goto(`${FIXTURE_URL}?mobile=1`);
    await page
      .getByTestId('drive-category-projects')
      .click({ timeout: 30_000 });
    const photo = page.locator('[data-drive-mobile-card="doc-thumb-photo"]');
    const clip = page.locator('[data-drive-mobile-card="doc-thumb-clip"]');
    await expect(photo.locator('[data-drive-thumbnail="ready"]')).toBeVisible({
      timeout: 20_000,
    });
    await expect(clip.locator('[data-drive-thumbnail="ready"]')).toBeVisible({
      timeout: 20_000,
    });
    await shot(page, 'phone-grid');
  });
});
