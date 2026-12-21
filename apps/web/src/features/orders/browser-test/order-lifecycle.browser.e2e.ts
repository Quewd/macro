import { expect, type Page, test } from '@playwright/test';

// Must not break: a paid order without requirements shows no clock and no
// Deliver; the buyer's requirements start the clock (due = send + delivery
// days). The header names the other party, deliveries read as versions
// newest first, revision rounds count against the cap, and a task carrying
// an order shows the order's clock. Desktop 1440 and phone 390, fictional
// people, the auth service faked by the test.
const SHOTS = process.env.ORDER_SHOTS;
const DAY = 86_400_000;
const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();

const base = {
  storeSlug: 'northside',
  listingSlug: 'spokesperson',
  title: 'Spokesperson video',
  packageKey: 'tier-1',
  packageTitle: 'Basic',
  words: 150,
  amountCents: 15_000,
  currency: 'USD',
  buyerName: 'Riley Moss',
  sellerName: 'Northside Studio',
  brief: '',
  deliveryDays: 2,
  revisionsAllowed: 2,
  revisionsUsed: 0,
  dueAt: null as string | null,
  paidAt: iso(NOW - DAY),
  requirementsSubmittedAt: null as string | null,
  taskId: null as string | null,
  createdAt: iso(NOW - DAY),
  messages: [] as unknown[],
  deliveries: [] as unknown[],
  revisions: [] as unknown[],
};
const delivery = (n: number, daysAgo: number) => ({
  id: `d-${n}`,
  sequence: n,
  message: n === 1 ? 'First cut.' : 'Second cut with the new hook.',
  files: [
    {
      kind: 'document',
      refId: `doc-${n}`,
      name: `spokesperson-v${n}.mp4`,
      linked: true,
    },
  ],
  createdAt: iso(NOW - daysAgo * DAY),
});

type Order = typeof base & {
  id: string;
  status: string;
  role: 'buyer' | 'seller';
  actions: string[];
};

function orders(): Record<string, Order> {
  return {
    'o-wait-buyer': {
      ...base,
      id: 'o-wait-buyer',
      status: 'awaiting_requirements',
      role: 'buyer',
      actions: ['submit_requirements', 'message'],
    },
    'o-wait-seller': {
      ...base,
      id: 'o-wait-seller',
      status: 'awaiting_requirements',
      role: 'seller',
      actions: ['message', 'link_task'],
    },
    'o-review-seller': {
      ...base,
      id: 'o-review-seller',
      brief: 'Thirty seconds, upbeat, end on the offer.',
      requirementsSubmittedAt: iso(NOW - 4 * DAY),
      dueAt: iso(NOW - 2 * DAY),
      status: 'delivered',
      role: 'seller',
      revisionsUsed: 1,
      taskId: 'task-review',
      actions: ['message', 'link_task'],
      deliveries: [delivery(1, 3), delivery(2, 1)],
      revisions: [
        {
          id: 'r-1',
          note: 'Shorter intro, please.',
          createdAt: iso(NOW - 2 * DAY),
        },
      ],
    },
    'o-cap-buyer': {
      ...base,
      id: 'o-cap-buyer',
      brief: 'Thirty seconds, upbeat, end on the offer.',
      requirementsSubmittedAt: iso(NOW - 6 * DAY),
      dueAt: iso(NOW - 4 * DAY),
      status: 'delivered',
      role: 'buyer',
      revisionsUsed: 2,
      actions: ['accept', 'message'],
      deliveries: [delivery(1, 5), delivery(2, 3), delivery(3, 1)],
      revisions: [
        {
          id: 'r-1',
          note: 'Shorter intro, please.',
          createdAt: iso(NOW - 4 * DAY),
        },
        { id: 'r-2', note: 'Brighter music.', createdAt: iso(NOW - 2 * DAY) },
      ],
    },
    'o-wait-task': {
      ...base,
      id: 'o-wait-task',
      status: 'awaiting_requirements',
      role: 'seller',
      taskId: 'task-wait',
      actions: ['message', 'link_task'],
    },
    'o-live-task': {
      ...base,
      id: 'o-live-task',
      brief: 'Thirty seconds, upbeat, end on the offer.',
      requirementsSubmittedAt: iso(NOW - DAY),
      dueAt: iso(NOW + 30 * 3_600_000),
      status: 'in_revision',
      role: 'seller',
      revisionsUsed: 1,
      taskId: 'task-live',
      actions: ['message', 'deliver', 'link_task'],
      deliveries: [delivery(1, 1)],
      revisions: [
        {
          id: 'r-1',
          note: 'Shorter intro, please.',
          createdAt: iso(NOW - 3_600_000),
        },
      ],
    },
  };
}

// A bearer the client accepts (exp in 2100); the fake service ignores it.
const TOKEN = `e30.${Buffer.from(JSON.stringify({ exp: 4_102_444_800 })).toString('base64url')}.x`;

async function fakeServices(page: Page) {
  const state = orders();
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  await page.routeWebSocket('**', (socket) => socket.close());
  await page.route('**/jwt/macro_api_token', (route) =>
    route.fulfill(json({ macro_api_token: TOKEN }))
  );
  // The real endpoint makes the task and puts the order on it in one call.
  await page.route('**/documents/create_task', (route) => {
    const orderId = route.request().postDataJSON().marketplaceOrderId;
    const order = orderId ? state[orderId] : undefined;
    if (orderId && (!order || order.taskId)) {
      return route.fulfill({ status: 409, body: '{}' });
    }
    if (order) order.taskId = 'task-new';
    return route.fulfill(
      json({
        documentId: 'task-new',
        documentMetadata: { documentId: 'task-new', documentName: 'task' },
        token: 'x',
        initialSnapshot: null,
      })
    );
  });
  await page.route('**/user/orders**', async (route) => {
    const url = new URL(route.request().url());
    const parts = url.pathname.split('/').filter(Boolean);
    const at = parts.indexOf('orders');
    const id = parts[at + 1];
    const step = parts[at + 2];
    if (!id) {
      const seller = Object.values(state).filter((o) => o.role === 'seller');
      return route.fulfill(json({ orders: seller }));
    }
    const order = state[id];
    if (!order) return route.fulfill({ status: 404, body: '{}' });
    if (step === 'requirements') {
      const now = Date.now();
      Object.assign(order, {
        brief: route.request().postDataJSON().body,
        status: 'in_progress',
        requirementsSubmittedAt: iso(now),
        dueAt: iso(now + order.deliveryDays * DAY),
        actions: ['message', 'cancel'],
      });
    }
    return route.fulfill(json(order));
  });
}

async function shot(page: Page, name: string) {
  await page.waitForTimeout(400);
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test.describe(device, () => {
    test.use({ viewport });

    test('buyer: no clock until the requirements arrive, then it starts', async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await fakeServices(page);
      await page.goto('/order-lifecycle.html?id=o-wait-buyer');
      const order = page.getByTestId('order-page');
      await expect(order.getByTestId('order-other-party')).toHaveText(
        'Northside Studio',
        { timeout: 30_000 }
      );
      await expect(order.getByTestId('order-waiting')).toBeVisible();
      await expect(order.getByTestId('order-due')).toHaveCount(0);
      await expect(order.getByTestId('order-requirements-form')).toBeVisible();
      await expect(order.getByTestId('order-deliver')).toHaveCount(0);
      await expect(
        order.locator('[data-stage="requirements"][data-state="current"]')
      ).toHaveCount(1);
      await expect(order.getByTestId('order-price')).toHaveText('$150');
      await shot(page, `order-buyer-waiting-${device}`);

      await order
        .getByRole('textbox', { name: 'Requirements' })
        .fill('Thirty seconds, upbeat, end on the offer.');
      const sent = Date.now();
      await order.getByTestId('order-requirements-send').click();
      await expect(order.getByTestId('order-due')).toBeVisible();
      await expect(order.getByTestId('order-waiting')).toHaveCount(0);
      await expect(order.getByTestId('order-requirements')).toHaveText(
        'Thirty seconds, upbeat, end on the offer.'
      );
      await expect(
        order.locator('[data-stage="in_progress"][data-state="current"]')
      ).toHaveCount(1);
      const due = new Date(sent + 2 * DAY).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
      });
      await expect(order.getByTestId('order-due')).toContainText(
        due.split(' ')[0]
      );
      await shot(page, `order-buyer-started-${device}`);
      expect(errors).toEqual([]);
    });

    test('seller: waiting order names the buyer, cannot deliver, goes on a task', async ({
      page,
    }) => {
      await fakeServices(page);
      await page.goto('/order-lifecycle.html?id=o-wait-seller');
      const order = page.getByTestId('order-page');
      await expect(order.getByTestId('order-other-party')).toHaveText(
        'Riley Moss',
        { timeout: 30_000 }
      );
      await expect(
        order.getByTestId('order-requirements-waiting')
      ).toBeVisible();
      await expect(order.getByTestId('order-deliver')).toHaveCount(0);
      await expect(order.getByTestId('order-requirements-form')).toHaveCount(0);
      await shot(page, `order-seller-waiting-${device}`);
      // One call makes the task with the order on it; no second link call.
      const links: string[] = [];
      page.on('request', (request) => {
        if (
          /\/user\/orders\/[^/]+\/task$/.test(new URL(request.url()).pathname)
        )
          links.push(request.url());
      });
      const created = page.waitForRequest('**/documents/create_task');
      await order.getByTestId('order-add-to-tasks').click();
      expect((await created).postDataJSON().marketplaceOrderId).toBe(
        'o-wait-seller'
      );
      await expect(order.getByTestId('order-open-task')).toBeVisible();
      await expect(order.getByTestId('order-add-to-tasks')).toHaveCount(0);
      expect(links).toEqual([]);
    });

    test('deliveries are versions; revision rounds count to the cap', async ({
      page,
    }) => {
      await fakeServices(page);
      await page.goto('/order-lifecycle.html?id=o-review-seller');
      const order = page.getByTestId('order-page');
      const versions = order.getByTestId('order-delivery');
      await expect(versions).toHaveCount(2, { timeout: 30_000 });
      await expect(versions.first()).toHaveAttribute('data-version', '2');
      await expect(versions.first()).toContainText('Version 2');
      await expect(
        versions.first().getByTestId('order-latest-version')
      ).toBeVisible();
      await expect(order.getByTestId('order-latest-version')).toHaveCount(1);
      await expect(order.getByTestId('order-revisions')).toHaveText(
        'Revision 1 of 2'
      );
      await expect(order.getByTestId('order-open-task')).toBeVisible();
      await shot(page, `order-seller-versions-${device}`);

      await page.goto('/order-lifecycle.html?id=o-cap-buyer');
      await expect(order.getByTestId('order-revisions')).toHaveText(
        'Revision 2 of 2',
        { timeout: 30_000 }
      );
      await expect(order.getByTestId('order-no-revisions')).toHaveText(
        'No revisions left'
      );
      await expect(
        order.getByRole('button', { name: /Request (a )?revision/i })
      ).toHaveCount(0);
      await shot(page, `order-buyer-at-cap-${device}`);
    });

    test('a task carrying an order runs on the order', async ({ page }) => {
      await fakeServices(page);
      await page.goto(
        '/order-lifecycle.html?view=task&ids=task-wait,task-live'
      );
      const grid = page.getByRole('grid', { name: 'Task cards' });
      const waiting = grid.getByRole('row', { name: 'task-wait' });
      const live = grid.getByRole('row', { name: 'task-live' });
      await expect(waiting).toContainText('Waiting on order requirements', {
        timeout: 30_000,
      });
      await expect(live).not.toContainText('Waiting on order requirements');
      await expect(live).toContainText(/\d+[dh]/);
      const panel = page.getByRole('region', { name: 'Task page task-live' });
      await expect(panel.getByTestId('task-order-price')).toHaveText('$150');
      await expect(panel.getByTestId('task-order-revisions')).toHaveText(
        'Revision 1 of 2'
      );
      await expect(panel.getByTestId('task-order-versions')).toContainText(
        'Version 1'
      );
      await expect(
        page
          .getByRole('region', { name: 'Task page task-wait' })
          .getByTestId('task-order-waiting')
      ).toBeVisible();
      expect(await page.locator('main').innerText()).not.toMatch(
        /Priority|Urgent|High|Medium|Low\b/
      );
      await shot(page, `task-orders-${device}`);
    });
  });
}
