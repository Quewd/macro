import { mkdirSync } from 'node:fs';
import { expect, type Page, type TestInfo, test } from '@playwright/test';

// Screenshots land in the proof folder when it is given, else beside the run.
const SHOTS =
  process.env.CLIENTS_SHOTS_DIR ??
  new URL('./test-results/shots', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const shot = async (page: Page, info: TestInfo, name: string) => {
  const width = info.project.name === 'phone' ? 390 : 1440;
  await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
};

// Fictional clients only.
const row = (kind: string, quewdId: string, metadata: object) => ({
  kind,
  quewdId,
  metadata,
});
const ITEMS: Record<string, object[]> = {
  brand: [
    row('brand', 'b-north', { name: 'northwind-films' }),
    row('brand', 'b-acme', { name: 'acme-studio', slug: 'acme' }),
    row('brand', 'b-pine', { name: 'pinecone-labs' }),
    row('brand', 'b-old', { name: 'retired-co', archived: true }),
  ],
  project: [
    row('project', 'p1', { name: 'Launch Ad', brandId: 'b-acme' }),
    row('project', 'p2', { name: 'Founder Story', brandId: 'b-acme' }),
    row('project', 'p3', { name: 'Holiday Spot', brandId: 'b-north' }),
  ],
  folder: [
    row('folder', 'f-clients', { name: 'Clients', path: 'Clients' }),
    row('folder', 'f-acme', {
      name: 'acme-studio',
      path: 'Clients/acme-studio',
    }),
    row('folder', 'f-launch', {
      name: 'Launch Ad',
      path: 'Clients/acme-studio/Launch Ad',
    }),
    row('folder', 'f-promo', {
      name: 'Promo',
      path: 'Clients/acme-studio/Promo',
    }),
  ],
  task: [
    row('task', 't1', {
      number: 12,
      title: 'Cut the 30s launch ad',
      stage: 'in_progress',
      brandId: 'b-acme',
    }),
    row('task', 't2', {
      number: 13,
      title: 'Holiday spot captions',
      stage: 'todo',
      brandId: 'b-north',
    }),
  ],
};
const CLIENT_FILES = [
  row('file', 'x-brief', {
    name: 'acme-studio - brief.pdf',
    mime: 'application/pdf',
    type: 'pdf',
    size: 120_000,
    folderId: 'f-acme',
  }),
];
const PORTAL = {
  client: 'acme-studio',
  projects: [
    {
      name: 'Founder Story',
      files: [],
    },
    {
      name: 'Launch Ad',
      files: [
        {
          id: 'x-v1',
          name: 'acme-studio - EDIT - v1.mp4',
          size: 9_000_000,
          status: 'approved',
        },
        {
          id: 'x-v2',
          name: 'acme-studio - EDIT - v2.mp4',
          size: 9_100_000,
          status: 'toReview',
        },
      ],
    },
  ],
  files: [
    {
      id: 'x-brief',
      name: 'acme-studio - brief.pdf',
      size: 120_000,
      status: 'toReview',
    },
  ],
  truncated: false,
};

/** A tab by its label: on touch the label, not the radio, takes the tap. */
const tab = (page: Page, label: string) =>
  page.getByRole('radiogroup').getByText(label, { exact: true }).click();

type Seen = { portalMade: number; portalOff: number; reviewed: string[] };

async function serve(page: Page): Promise<Seen> {
  const seen: Seen = { portalMade: 0, portalOff: 0, reviewed: [] };
  if (process.env.CLIENTS_DEBUG)
    page.on('console', (m) => {
      if (m.type() === 'error') console.log('PAGE', m.text());
    });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  let live = false;
  await page.route('**/quewd/items?*', async (route) => {
    const url = new URL(route.request().url());
    const kind = url.searchParams.get('kind') ?? '';
    const items =
      kind === 'file'
        ? url.searchParams.get('folderId') === 'f-acme'
          ? CLIENT_FILES
          : []
        : (ITEMS[kind] ?? []);
    await route.fulfill({ json: { items, scoped: kind === 'file' } });
  });
  await page.route('**/quewd/portal-links**', async (route) => {
    const method = route.request().method();
    if (method === 'POST') {
      seen.portalMade += 1;
      live = true;
      return route.fulfill({
        json: { token: 'tok-demo', folderPath: 'Clients/acme-studio' },
      });
    }
    if (method === 'DELETE') {
      seen.portalOff += 1;
      live = false;
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fulfill({
      json: {
        live,
        createdAt: live ? 1_782_000_000 : null,
        folderPath: live ? 'Clients/acme-studio' : null,
      },
    });
  });
  await page.route('**/quewd/portal/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/tok-demo/review')) {
      const body = route.request().postDataJSON() as { fileId: string };
      seen.reviewed.push(body.fileId);
      return route.fulfill({ json: { token: 'share-1' } });
    }
    if (url.pathname.endsWith('/tok-demo'))
      return route.fulfill({ json: PORTAL });
    if (url.pathname.endsWith('/tok-busy'))
      return route.fulfill({ status: 502, body: '' });
    return route.fulfill({ status: 404, body: '' });
  });
  return seen;
}

test('A1 the Clients list shows live clients by name and opens one', async ({
  page,
}, info) => {
  await serve(page);
  await page.goto('/index.html');
  const cards = page.getByTestId('client-card');
  await expect(cards).toHaveCount(3);
  await expect(cards).toHaveText([
    /acme-studio.*2 projects/,
    /northwind-films.*1 project/,
    /pinecone-labs.*0 projects/,
  ]);
  await expect(page.getByText('retired-co')).toHaveCount(0);
  await shot(page, info, 'clients-list');
  await cards.first().click();
  await expect(page.getByTestId('client-page')).toContainText('acme-studio');
});

test('A2 A4 a client page shows its projects, files, Quew and makes a portal link', async ({
  page,
}, info) => {
  const seen = await serve(page);
  await page.goto('/index.html?client=b-acme');
  const projects = page.getByTestId('client-project');
  await expect(projects).toHaveText([
    /Founder Story/,
    /Launch Ad.*Open in Assets/,
    /Promo.*Open in Assets/,
  ]);
  await page.getByTestId('portal-make').click();
  await expect(page.getByTestId('portal-url')).toHaveText(
    /\/portal\/tok-demo$/
  );
  expect(seen.portalMade).toBe(1);
  await expect(page.getByTestId('portal-make')).toHaveText('New link');
  // The owner sees which folder the link shows.
  await expect(page.getByTestId('portal-folder')).toHaveText(
    'Shows Assets › Clients/acme-studio'
  );
  await shot(page, info, 'client-page');
  // New link and Turn off ask first; cancelling changes nothing.
  await page.getByTestId('portal-make').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Make a new link?');
  await shot(page, info, 'portal-confirm');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(seen.portalMade).toBe(1);
  await page.getByTestId('portal-off').click();
  await expect(dialog).toContainText('Turn off the portal?');
  await dialog.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByTestId('portal-make')).toHaveText('Make portal link');
  expect(seen.portalOff).toBe(1);
  await tab(page, 'Files');
  await expect(page.getByTestId('client-files')).toContainText(
    'acme-studio - brief.pdf'
  );
  await expect(page.getByTestId('client-files')).toContainText('Launch Ad');
  await shot(page, info, 'client-files');
  await tab(page, 'Quew');
  await expect(page.getByText('Cut the 30s launch ad')).toBeVisible();
  await expect(page.getByText('Holiday spot captions')).toHaveCount(0);
});

test('A4 a client with no folder of its own gets no portal link', async ({
  page,
}) => {
  const seen = await serve(page);
  await page.goto('/index.html?client=b-north');
  await expect(page.getByTestId('portal-no-folder')).toContainText(
    'Clients/northwind-films'
  );
  await expect(page.getByTestId('portal-make')).toBeDisabled();
  expect(seen.portalMade).toBe(0);
});

test('A2 an unknown client says so', async ({ page }) => {
  await serve(page);
  await page.goto('/index.html?client=nope');
  await expect(page.getByText('This client isn’t in your list.')).toBeVisible();
});

test('A5 the portal shows the client its projects and opens the review page', async ({
  page,
}, info) => {
  const seen = await serve(page);
  await page.goto('/index.html?portal=tok-demo');
  await expect(page.getByTestId('portal-client')).toHaveText('acme-studio');
  await expect(page.getByTestId('portal-project')).toHaveCount(2);
  await expect(page.getByTestId('portal-file')).toHaveCount(3);
  await shot(page, info, 'portal');
  await tab(page, 'Approved');
  await expect(page.getByTestId('portal-file')).toHaveText([
    /EDIT - v1\.mp4.*Approved/,
  ]);
  await tab(page, 'To review');
  await expect(page.getByTestId('portal-file')).toHaveCount(2);
  await page
    .getByTestId('portal-file')
    .filter({ hasText: 'v2.mp4' })
    .getByRole('button', { name: 'Review' })
    .click();
  await expect(page).toHaveURL(/\/share\/share-1$/);
  expect(seen.reviewed).toEqual(['x-v2']);
});

test('A6 an unknown or turned-off portal link is not available', async ({
  page,
}, info) => {
  await serve(page);
  await page.goto('/index.html?portal=old-token');
  await expect(page.getByTestId('portal-gone')).toContainText(
    'This link isn’t available'
  );
  await shot(page, info, 'portal-gone');
});

test('A6 a portal that fails to load offers Retry, not "not available"', async ({
  page,
}) => {
  await serve(page);
  await page.goto('/index.html?portal=tok-busy');
  await expect(page.getByTestId('portal-error')).toContainText(
    'The portal didn’t load.'
  );
  await expect(page.getByTestId('portal-gone')).toHaveCount(0);
});
