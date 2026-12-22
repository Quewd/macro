import { expect, type Page, test } from '@playwright/test';

const PAGE = '/src/features/studio/browser-test/iq-code.html';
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
const SESSION = 'iq-session';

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
  /** Calls the program made to POST /images/generate (mocked model). */
  imageCalls: unknown[];
  /** Saved program records, by execution id. */
  programs: Map<string, { source: string; status: 'running' | 'succeeded' }>;
  historyReads: number;
  assetsSaves: string[];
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
    imageCalls: [],
    programs: new Map(),
    historyReads: 0,
    assetsSaves: [],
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
    // Chat markdown loads an outside picture through the image proxy.
    const proxied = url.pathname.endsWith('/image-proxy/proxy')
      ? new URL(url.searchParams.get('url') ?? '')
      : undefined;
    if (proxied && proxied.origin === STATIC) {
      const index =
        Number(proxied.pathname.replace(/\D/g, '')) % pictures.length;
      return route.fulfill({ contentType: 'image/png', body: pictures[index] });
    }
    if (url.origin === STATIC) {
      const index = Number(url.pathname.replace(/\D/g, '')) % pictures.length;
      return route.fulfill({ contentType: 'image/png', body: pictures[index] });
    }
    // The session running iQ's program. The program's one SDK call is
    // macro.images.generate, i.e. POST /images/generate: the server (mocked
    // model) files the image into the Studio folder in Assets and records the
    // History row already linked, then answers the program.
    if (url.pathname === '/iq-fixture/run-program') {
      const { executionId, source, prompt } = request.postDataJSON() as {
        executionId: string;
        source: string;
        prompt: string;
      };
      server.programs.set(executionId, { source, status: 'running' });
      server.imageCalls.push({ prompt, aspectRatio: 'widescreen' });
      const made = row(100 + server.imageCalls.length, {
        prompt,
        aspectRatio: '16:9',
        url: `${STATIC}/5.png`,
        width: 1344,
        height: 768,
        createdAt: new Date().toISOString(),
        documentId: `doc-${server.imageCalls.length}`,
      });
      server.rows.unshift(made);
      server.programs.set(executionId, { source, status: 'succeeded' });
      const markdown = `<m-image>${JSON.stringify({
        url: made.url,
        alt: '',
        srcType: 'url',
        width: made.width,
        height: made.height,
        scale: 1,
      })}</m-image>`;
      return json(200, { markdown });
    }
    const program = url.pathname.match(
      /\/agent-sessions\/([^/]+)\/code-executions\/([^/]+)$/
    );
    if (program) {
      const saved = server.programs.get(program[2]!);
      if (program[1] !== SESSION || !saved) return json(404, {});
      return json(200, {
        executionId: program[2],
        source: saved.source,
        status: saved.status,
        activity: [
          {
            id: 1,
            label: 'Generate image',
            status: saved.status === 'running' ? 'running' : 'completed',
          },
        ],
        activityTruncated: false,
        calls: [],
        result: null,
        error: null,
      });
    }
    const studio = url.pathname.search(/\/studio\/(generations|assets-folder)/);
    if (studio !== -1) {
      const path = url.pathname.slice(studio);
      if (path === '/studio/generations' && request.method() === 'GET') {
        server.historyReads += 1;
        return json(200, { generations: server.rows, hasMore: false });
      }
      if (path.endsWith('/assets') && request.method() === 'POST') {
        server.assetsSaves.push(path);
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
  await page.screenshot({ path: `${SHOTS}/${width}-code-${name}.png` });
  if (width < 768) {
    for (const part of ['iq-thread', 'studio']) {
      await page
        .getByTestId(part)
        .screenshot({ path: `${SHOTS}/${width}-code-${name}-${part}.png` });
    }
  }
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test.describe(`iQ code mode image at ${viewport.width}`, () => {
    test.use({ viewport });

    test('iQ’s program makes an image: it shows in the reply and leads Studio History', async ({
      page,
    }) => {
      const server = await serve(page, [row(0), row(1), row(2)]);
      await page.goto(PAGE, { waitUntil: 'commit' });
      const tiles = page.getByTestId('studio-history-tile');
      await expect(tiles).toHaveCount(3, { timeout: 90_000 });
      const readsBefore = server.historyReads;

      await page.evaluate((prompt) => window.iqRun(prompt), ASK);
      const thread = page.getByTestId('iq-thread');
      // The program's own row, with its SDK step.
      await expect(thread.getByText('Generate image').first()).toBeVisible();
      const replyImage = thread.getByTestId('iq-reply').locator('img');
      await expect(replyImage).toBeVisible();
      await expect
        .poll(() =>
          replyImage.evaluate((img: HTMLImageElement) => img.naturalWidth)
        )
        .toBeGreaterThan(0);
      expect(server.imageCalls).toEqual([
        { prompt: ASK, aspectRatio: 'widescreen' },
      ]);

      // The run ending refreshed History once: the same image leads it,
      // already in the Studio folder in Assets (the server filed it).
      await expect(tiles).toHaveCount(4);
      expect(server.historyReads).toBe(readsBefore + 1);
      await expect(tiles.first()).toHaveAttribute('aria-label', ASK);
      // The reply loads it through the chat's image proxy; same picture.
      const replySrc = new URL((await replyImage.getAttribute('src'))!);
      await expect(tiles.first().locator('img')).toHaveAttribute(
        'src',
        replySrc.searchParams.get('url') ?? replySrc.href
      );
      await tiles.first().click();
      await expect(
        page.getByTestId('studio-viewer').getByTestId('studio-in-assets')
      ).toBeVisible();
      await page.keyboard.press('Escape');
      expect(server.assetsSaves).toEqual([]);
      expect(server.dssCalls).toEqual([]);
      await page.waitForFunction(() =>
        [...document.querySelectorAll('img')].every(
          (img) => img.complete && img.naturalWidth > 0
        )
      );
      await shot(page, '1-image-in-reply-and-history');
      expect(server.offMachine).toEqual([]);
    });
  });
}
