import { expect, type Page, test } from '@playwright/test';

const PAGE = '/src/features/studio/browser-test/studio.html';
const SHOTS = process.env.STUDIO_SHOTS;
const STATIC = 'https://static.studio.test';

type Row = {
  id: string;
  tool: string;
  model: string;
  mediaType: 'image';
  prompt: string;
  aspectRatio: string;
  url: string;
  staticFileId: string;
  width: number;
  height: number;
  documentId: string | null;
  createdAt: string;
};

// Invented prompts and pictures: no person, client or provider is involved.
const PROMPTS = [
  'A glass studio on a cliff above a calm blue sea, morning light',
  'Macro photo of a dew drop on a blue petal',
  'A paper boat on a still lake at dawn',
  'Minimal desk with a white camera and soft window light',
  'City skyline in blue hour, long exposure',
  'A white ceramic cup on a blue linen cloth',
  'Northern lights over a snowy pine forest',
];

function row(index: number, overrides: Partial<Row> = {}): Row {
  const id = `0193f0a0-0000-7000-8000-${String(index).padStart(12, '0')}`;
  return {
    id,
    tool: 'image',
    model: 'nano-banana',
    mediaType: 'image',
    prompt: PROMPTS[index % PROMPTS.length]!,
    aspectRatio: '1:1',
    url: `${STATIC}/${index}.png`,
    staticFileId: `0193f0a0-0000-7000-9000-${String(index).padStart(12, '0')}`,
    width: 1024,
    height: 1024,
    documentId: null,
    createdAt: new Date(
      Date.UTC(2026, 11, 21, 12, 0, 60 - index)
    ).toISOString(),
    ...overrides,
  };
}

type Server = {
  rows: Row[];
  generateBodies: unknown[];
  generateStatus: number;
  /** History writes that fail before one goes through (POST .../record). */
  historyDown: number;
  records: string[];
  deleted: string[];
  deleteStatus: number;
  assetsSaves: string[];
  dssCalls: string[];
  offMachine: string[];
};

/** Draws an invented blue picture in the browser; returns its PNG bytes. */
async function picture(page: Page, seed: number): Promise<Buffer> {
  const data = await page.evaluate((n) => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const g = canvas.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, `hsl(${195 + n * 4}, 90%, ${70 - n * 3}%)`);
    grad.addColorStop(1, `hsl(${215 + n * 3}, 85%, ${30 + n * 2}%)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.arc(160 + n * 30, 200 + (n % 3) * 40, 60 + n * 6, 0, Math.PI * 2);
    g.fill();
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, seed);
  return Buffer.from(data, 'base64');
}

async function serve(page: Page, rows: Row[]): Promise<Server> {
  const server: Server = {
    rows,
    generateBodies: [],
    generateStatus: 200,
    historyDown: 0,
    records: [],
    deleted: [],
    deleteStatus: 204,
    assetsSaves: [],
    dssCalls: [],
    offMachine: [],
  };
  await page.goto('about:blank');
  const pictures = await Promise.all(
    Array.from({ length: 12 }, (_, i) => picture(page, i))
  );
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === STATIC) {
      const index = Number(url.pathname.replace(/\D/g, '')) % pictures.length;
      return route.fulfill({ contentType: 'image/png', body: pictures[index] });
    }
    // The fixture's own path has /studio/ in it too; match the endpoints only.
    const studio = url.pathname.search(/\/studio\/(generations|assets-folder)/);
    if (studio !== -1) {
      const path = url.pathname.slice(studio);
      const json = (status: number, body: unknown) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          body: JSON.stringify(body),
        });
      if (path === '/studio/generations' && request.method() === 'GET') {
        const limit = Number(url.searchParams.get('limit') ?? 60);
        const before = url.searchParams.get('beforeId');
        const start = before
          ? server.rows.findIndex((r) => r.id === before) + 1
          : 0;
        const page = server.rows.slice(start, start + limit);
        return json(200, {
          generations: page,
          hasMore: start + limit < server.rows.length,
        });
      }
      if (path === '/studio/generations/image') {
        server.generateBodies.push(request.postDataJSON());
        if (server.generateStatus !== 200) {
          return json(server.generateStatus, { message: 'refused' });
        }
        const made = row(100 + server.generateBodies.length, {
          prompt: (request.postDataJSON() as { prompt: string }).prompt,
          aspectRatio: '16:9',
          width: 1344,
          height: 768,
          createdAt: new Date().toISOString(),
        });
        if (server.historyDown > 0) {
          // Made and charged, but History was not written: the server answers
          // the image's record so it can be kept without a new charge.
          server.historyDown -= 1;
          return json(503, {
            error: 'Made, but not saved to Studio History; try again',
            code: 'history_unavailable',
            record: {
              generationId: made.id,
              staticFileId: made.staticFileId,
              url: made.url,
              prompt: made.prompt,
              aspectRatio: made.aspectRatio,
              width: made.width,
              height: made.height,
              documentId: 'doc-made',
            },
          });
        }
        server.rows.unshift(made);
        return json(200, made);
      }
      if (
        path === '/studio/generations/record' &&
        request.method() === 'POST'
      ) {
        const pending = request.postDataJSON() as {
          generationId: string;
          staticFileId: string;
          url: string;
          prompt: string;
          aspectRatio: string;
          width: number;
          height: number;
          documentId: string;
        };
        server.records.push(pending.generationId);
        if (server.historyDown > 0) {
          server.historyDown -= 1;
          return json(503, { error: 'down', code: 'history_unavailable' });
        }
        const existing = server.rows.find((r) => r.id === pending.generationId);
        if (existing) return json(200, existing);
        const kept = row(0, {
          id: pending.generationId,
          prompt: pending.prompt,
          aspectRatio: pending.aspectRatio,
          url: pending.url,
          staticFileId: pending.staticFileId,
          width: pending.width,
          height: pending.height,
          documentId: pending.documentId,
          createdAt: new Date().toISOString(),
        });
        server.rows.unshift(kept);
        return json(200, kept);
      }
      if (request.method() === 'DELETE') {
        if (server.deleteStatus !== 204) {
          return json(server.deleteStatus, { error: 'unavailable' });
        }
        server.deleted.push(path.split('/').pop()!);
        server.rows = server.rows.filter((r) => !path.endsWith(r.id));
        return route.fulfill({ status: 204 });
      }
      // The server's save into Assets: answers "unavailable" so Studio must
      // say the copy failed (the crates' tests cover a successful save).
      if (path.endsWith('/assets') && request.method() === 'POST') {
        server.assetsSaves.push(path.split('/').at(-2)!);
        return json(503, { error: 'Not saved', code: 'assets_unavailable' });
      }
      return json(404, {});
    }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!loopback && !['data:', 'blob:'].includes(url.protocol)) {
      server.offMachine.push(url.href);
      return route.abort('blockedbyclient');
    }
    // The browser never uploads to Assets itself.
    if (url.pathname.includes('/gateway/dss/')) {
      server.dssCalls.push(url.pathname);
      return route.fulfill({ status: 503, body: '' });
    }
    if (url.pathname.startsWith('/__macro_dev/')) {
      // Session refresh: a stand-in token, so the client sends its request.
      if (url.pathname.includes('/auth/')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ access_token: 'test', token: 'test' }),
        });
      }
      server.offMachine.push(url.href);
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  return server;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  // Let colour transitions settle.
  await page.waitForTimeout(300);
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: `${SHOTS}/${width}-${name}.png` });
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`Studio at ${viewport.width}`, () => {
    test.use({ viewport });

    test('hub lists every tool and opens Image', async ({ page }) => {
      await serve(page, []);
      await page.goto(PAGE, { waitUntil: 'commit' });
      await expect(page.getByTestId('studio-hub')).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.locator('[data-testid^="studio-tool-"]')).toHaveCount(
        16
      );
      await shot(page, '1-hub');
      await page.getByTestId('studio-tool-image').click();
      await expect(page.getByTestId('studio-tool-page')).toHaveAttribute(
        'data-tool',
        'image'
      );
      expect(
        await page.evaluate(() => window.studioOpened.at(-1)?.params)
      ).toEqual({ tool: 'image' });
    });

    test('image: History, generate, viewer, remove', async ({ page }) => {
      const server = await serve(
        page,
        Array.from({ length: 7 }, (_, i) =>
          row(i, i === 2 ? { documentId: 'doc-2' } : {})
        )
      );
      await page.goto(`${PAGE}?tool=image`, { waitUntil: 'commit' });
      const tiles = page.getByTestId('studio-history-tile');
      await expect(tiles).toHaveCount(7, { timeout: 90_000 });
      await expect(page.getByTestId('studio-model')).toContainText(
        'Nano Banana'
      );
      await page.waitForFunction(() =>
        [...document.querySelectorAll('img')].every(
          (img) => img.complete && img.naturalWidth > 0
        )
      );
      await shot(page, '2-image-history');

      await page.getByTestId('studio-prompt').fill('A lighthouse at dusk');
      await page.getByRole('button', { name: '16:9' }).click();
      await expect(page.getByRole('button', { name: '16:9' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      await page.mouse.move(0, 0);
      await shot(page, '2b-composer-ready');
      await page.getByTestId('studio-generate').click();
      await expect(tiles).toHaveCount(8);
      expect(server.generateBodies.at(-1)).toMatchObject({
        prompt: 'A lighthouse at dusk',
        aspectRatio: 'widescreen',
      });
      // The server's copy into Assets failed, so Studio asks it once more.
      await expect.poll(() => server.assetsSaves.length).toBe(1);
      // The newest generation leads History.
      await expect(tiles.first()).toHaveAttribute(
        'aria-label',
        'A lighthouse at dusk'
      );

      await tiles.nth(1).click();
      const viewer = page.getByTestId('studio-viewer');
      await expect(viewer).toBeVisible();
      await expect(viewer).toContainText(PROMPTS[0]!);
      await expect(viewer).toContainText('Nano Banana');
      await shot(page, '3-viewer');

      await viewer.getByTestId('studio-recreate').click();
      await expect(page.getByTestId('studio-prompt')).toHaveValue(PROMPTS[0]!);

      // Remove asks first; Cancel keeps the picture.
      const removeFromHistory = async () => {
        await tiles.nth(1).click();
        await viewer
          .getByRole('button', { name: 'Remove from History' })
          .click();
        return page.getByRole('dialog', { name: 'Remove from History?' });
      };
      let confirm = await removeFromHistory();
      await expect(confirm).toBeVisible();
      await shot(page, '3c-remove-confirm');
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await expect(tiles).toHaveCount(8);
      expect(server.deleted).toEqual([]);

      // A remove the server refuses puts the picture back and says so.
      server.deleteStatus = 503;
      confirm = await removeFromHistory();
      await confirm
        .getByRole('button', { name: 'Remove', exact: true })
        .click();
      await expect(
        page.getByText('Couldn’t remove it. Try again.')
      ).toBeVisible();
      await expect(tiles).toHaveCount(8);
      await shot(page, '3d-remove-failed');

      server.deleteStatus = 204;
      confirm = await removeFromHistory();
      await confirm
        .getByRole('button', { name: 'Remove', exact: true })
        .click();
      await expect(tiles).toHaveCount(7);
      expect(server.deleted).toEqual([row(0).id]);

      // A generation already copied into Assets opens there.
      await page.getByRole('button', { name: PROMPTS[2]! }).click();
      await expect(viewer.getByTestId('studio-open-assets')).toBeVisible();
      await expect(viewer.getByTestId('studio-in-assets')).toBeVisible();
      await page.keyboard.press('Escape');

      // The new one's copy failed (Assets answered "unavailable"): it says so.
      expect(server.dssCalls).toEqual([]);
      await tiles.first().click();
      await expect(viewer).toContainText('Couldn’t save to Assets');
      await expect(viewer.getByTestId('studio-save-assets')).toBeEnabled();
      await shot(page, '3b-viewer-save-failed');
      expect(server.offMachine).toEqual([]);
    });

    test('image: a refused prompt says so', async ({ page }) => {
      const server = await serve(page, [row(0)]);
      server.generateStatus = 422;
      await page.goto(`${PAGE}?tool=image`, { waitUntil: 'commit' });
      await expect(page.getByTestId('studio-history-tile')).toHaveCount(1, {
        timeout: 90_000,
      });
      await page.getByTestId('studio-prompt').fill('Something refused');
      await page.getByTestId('studio-generate').click();
      await expect(page.getByTestId('studio-error')).toContainText('make that');
      await shot(page, '4-refused');
    });

    test('image: a History write that failed says so and keeps the image on Try again', async ({
      page,
    }) => {
      const server = await serve(page, [row(0)]);
      // The generate's own write and its automatic retry both fail.
      server.historyDown = 2;
      await page.goto(`${PAGE}?tool=image`, { waitUntil: 'commit' });
      const tiles = page.getByTestId('studio-history-tile');
      await expect(tiles).toHaveCount(1, { timeout: 90_000 });
      await page.getByTestId('studio-prompt').fill('A kite over the dunes');
      await page.getByTestId('studio-generate').click();
      await expect(page.getByTestId('studio-error')).toContainText(
        'not saved to History'
      );
      await expect(tiles).toHaveCount(1);
      await shot(page, '5-not-recorded');

      await page.getByTestId('studio-retry-record').click();
      await expect(tiles).toHaveCount(2);
      await expect(tiles.first()).toHaveAttribute(
        'aria-label',
        'A kite over the dunes'
      );
      await expect(page.getByTestId('studio-error')).toHaveCount(0);
      // Charged once; the same image recorded under one id, no second copy.
      expect(server.generateBodies).toHaveLength(1);
      expect(new Set(server.records).size).toBe(1);
      expect(server.records).toHaveLength(2);
      await shot(page, '6-kept-after-retry');
      expect(server.offMachine).toEqual([]);
    });

    test('video: same composer, Generate off until connected', async ({
      page,
    }) => {
      await serve(page, []);
      await page.goto(`${PAGE}?tool=video`, { waitUntil: 'commit' });
      await expect(page.getByTestId('studio-not-connected')).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.getByTestId('studio-generate')).toBeDisabled();
      await shot(page, '5-video-not-connected');
    });
  });
}
