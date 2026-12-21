import { expect, type Page, test } from '@playwright/test';

const PAGE = '/src/features/studio/browser-test/iq-image.html';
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
const EARLIER = [
  'A glass studio on a cliff above a calm blue sea, morning light',
  'Macro photo of a dew drop on a blue petal',
  'A paper boat on a still lake at dawn',
];
const ASK = 'A lighthouse at dusk, widescreen';

function row(index: number, overrides: Partial<Row> = {}): Row {
  return {
    id: `0193f0a0-0000-7000-8000-${String(index).padStart(12, '0')}`,
    tool: 'image',
    model: 'nano-banana',
    mediaType: 'image',
    prompt: EARLIER[index % EARLIER.length]!,
    aspectRatio: '1:1',
    url: `${STATIC}/${index}.png`,
    staticFileId: `0193f0a0-0000-7000-9000-${String(index).padStart(12, '0')}`,
    width: 1024,
    height: 1024,
    documentId: null,
    createdAt: new Date(
      Date.UTC(2026, 11, 21, 12, 0, 50 - index)
    ).toISOString(),
    ...overrides,
  };
}

type Server = {
  rows: Row[];
  toolRuns: unknown[];
  assetsFolderReads: number;
  dssCalls: string[];
  offMachine: string[];
};

/** Draws an invented picture in the browser; returns its PNG bytes. */
async function picture(page: Page, seed: number): Promise<Buffer> {
  const data = await page.evaluate((n) => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const g = canvas.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 360);
    grad.addColorStop(0, `hsl(${20 + n * 12}, 85%, 65%)`);
    grad.addColorStop(1, `hsl(${220 + n * 6}, 70%, ${25 + n * 3}%)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 640, 360);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.fillRect(300 + n * 10, 120, 26, 150);
    g.beginPath();
    g.arc(313 + n * 10, 115, 22, 0, Math.PI * 2);
    g.fill();
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, seed);
  return Buffer.from(data, 'base64');
}

async function serve(page: Page, rows: Row[]): Promise<Server> {
  const server: Server = {
    rows,
    toolRuns: [],
    assetsFolderReads: 0,
    dssCalls: [],
    offMachine: [],
  };
  await page.goto('about:blank');
  const pictures = await Promise.all(
    Array.from({ length: 8 }, (_, i) => picture(page, i))
  );
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    if (url.origin === STATIC) {
      const index = Number(url.pathname.replace(/\D/g, '')) % pictures.length;
      return route.fulfill({ contentType: 'image/png', body: pictures[index] });
    }
    // The server's side of iQ's GenerateImage call (mocked model): the tool
    // records the History row for the person, then answers its result.
    if (url.pathname === '/iq-fixture/generate-image') {
      const input = request.postDataJSON() as { prompt: string };
      server.toolRuns.push(input);
      const made = row(100 + server.toolRuns.length, {
        prompt: input.prompt,
        aspectRatio: '16:9',
        url: `${STATIC}/${5}.png`,
        width: 1344,
        height: 768,
        createdAt: new Date().toISOString(),
      });
      server.rows.unshift(made);
      return json(200, {
        staticFileId: made.staticFileId,
        url: made.url,
        mimeType: 'image/png',
        sizeBytes: 1234,
        width: made.width,
        height: made.height,
        studioGenerationId: made.id,
      });
    }
    const studio = url.pathname.search(/\/studio\/(generations|assets-folder)/);
    if (studio !== -1) {
      const path = url.pathname.slice(studio);
      if (path === '/studio/generations' && request.method() === 'GET') {
        return json(200, { generations: server.rows, hasMore: false });
      }
      if (path === '/studio/assets-folder') {
        server.assetsFolderReads += 1;
        return json(200, { folderId: 'folder-1' });
      }
      return json(404, {});
    }
    if (url.pathname.includes('/gateway/dss/')) {
      server.dssCalls.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 503, body: '' });
    }
    if (url.pathname.startsWith('/__macro_dev/')) {
      if (url.pathname.includes('/auth/')) {
        return json(200, { access_token: 'test', token: 'test' });
      }
      server.offMachine.push(url.href);
      return route.abort('blockedbyclient');
    }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (!loopback && !['data:', 'blob:'].includes(url.protocol)) {
      server.offMachine.push(url.href);
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  return server;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(300);
  const width = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: `${SHOTS}/${width}-${name}.png` });
  if (width < 768) {
    // A phone shows one at a time: the iQ thread, then Studio.
    for (const part of ['iq-thread', 'studio']) {
      await page
        .getByTestId(part)
        .screenshot({ path: `${SHOTS}/${width}-${name}-${part}.png` });
    }
  }
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`iQ image at ${viewport.width}`, () => {
    test.use({ viewport });

    test('asking iQ for an image shows it in chat and in Studio History', async ({
      page,
    }) => {
      const server = await serve(page, [row(0), row(1), row(2)]);
      await page.goto(PAGE, { waitUntil: 'commit' });
      const tiles = page.getByTestId('studio-history-tile');
      await expect(tiles).toHaveCount(3, { timeout: 90_000 });
      await shot(page, '1-before-ask');

      await page.evaluate((prompt) => window.iqAsk(prompt), ASK);
      const thread = page.getByTestId('iq-thread');
      const chatImage = thread.getByRole('img', { name: 'Generated image' });
      await expect(chatImage).toBeVisible();
      await expect
        .poll(() =>
          chatImage.evaluate((img: HTMLImageElement) => img.naturalWidth)
        )
        .toBeGreaterThan(0);
      expect(server.toolRuns).toEqual([
        { prompt: ASK, aspectRatio: 'widescreen' },
      ]);

      // The same image leads Studio's History, and its copy into the Studio
      // folder in Assets was started with Studio's own save.
      await expect(tiles).toHaveCount(4);
      await expect(tiles.first()).toHaveAttribute('aria-label', ASK);
      const chatSrc = await chatImage.getAttribute('src');
      await expect(tiles.first().locator('img')).toHaveAttribute(
        'src',
        chatSrc!
      );
      await expect.poll(() => server.assetsFolderReads).toBe(1);
      await expect.poll(() => server.dssCalls.length).toBeGreaterThan(0);
      await page.waitForFunction(() =>
        [...document.querySelectorAll('img')].every(
          (img) => img.complete && img.naturalWidth > 0
        )
      );
      await shot(page, '2-image-in-chat-and-history');
      console.log('dss calls:', server.dssCalls.join(', '));
      expect(server.offMachine).toEqual([]);
    });

    test('reopening a thread with an earlier image copies nothing again', async ({
      page,
    }) => {
      const earlier = row(0, { documentId: 'doc-0' });
      const server = await serve(page, [earlier]);
      await page.goto(PAGE, { waitUntil: 'commit' });
      await expect(page.getByTestId('studio-history-tile')).toHaveCount(1, {
        timeout: 90_000,
      });
      await page.evaluate(
        ([prompt, output]) => window.iqShowEarlier(prompt, output),
        [
          earlier.prompt,
          {
            staticFileId: earlier.staticFileId,
            url: earlier.url,
            mimeType: 'image/png',
            sizeBytes: 1234,
            width: earlier.width,
            height: earlier.height,
            studioGenerationId: earlier.id,
          },
        ] as const
      );
      await expect(
        page
          .getByTestId('iq-thread')
          .getByRole('img', { name: 'Generated image' })
      ).toBeVisible();
      await page.waitForTimeout(1500);
      expect(server.assetsFolderReads).toBe(0);
      expect(server.dssCalls).toEqual([]);
    });
  });
}
