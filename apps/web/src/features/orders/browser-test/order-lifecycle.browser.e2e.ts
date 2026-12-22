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
  paidAt: iso(NOW - 8 * DAY),
  requirementsSubmittedAt: null as string | null,
  requirementsRemindedAt: null as string | null,
  requirementsSkippedAt: null as string | null,
  deliveredAt: null as string | null,
  reviewDueAt: null as string | null,
  extensionRequestedAt: null as string | null,
  extensionDueAt: null as string | null,
  extensionReason: null as string | null,
  taskId: null as string | null,
  createdAt: iso(NOW - 8 * DAY),
  messages: [] as unknown[],
  deliveries: [] as unknown[],
  revisions: [] as unknown[],
  extensions: [] as unknown[],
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
      deliveredAt: iso(NOW - 1 * DAY),
      // Automatic completion on: two days of the window are left.
      reviewDueAt: iso(NOW + 2 * DAY),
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
    'o-remind-seller': {
      ...base,
      id: 'o-remind-seller',
      status: 'awaiting_requirements',
      role: 'seller',
      actions: [
        'message',
        'link_task',
        'remind_requirements',
        'skip_requirements',
      ],
    },
    'o-extend-seller': {
      ...base,
      id: 'o-extend-seller',
      brief: 'Thirty seconds, upbeat, end on the offer.',
      requirementsSubmittedAt: iso(NOW - DAY),
      dueAt: iso(NOW + DAY),
      status: 'in_progress',
      role: 'seller',
      actions: ['message', 'deliver', 'link_task', 'request_extension'],
    },
    'o-extend-buyer': {
      ...base,
      id: 'o-extend-buyer',
      brief: 'Thirty seconds, upbeat, end on the offer.',
      requirementsSubmittedAt: iso(NOW - DAY),
      dueAt: iso(NOW + DAY),
      extensionRequestedAt: iso(NOW - 3_600_000),
      extensionDueAt: iso(NOW + 3 * DAY),
      extensionReason: 'The location fell through; reshooting Friday.',
      status: 'in_progress',
      role: 'buyer',
      actions: ['message', 'decide_extension'],
      extensions: [
        {
          id: 'x-1',
          previousDueAt: iso(NOW + DAY),
          proposedDueAt: iso(NOW + 3 * DAY),
          reason: 'The location fell through; reshooting Friday.',
          requestedAt: iso(NOW - 3_600_000),
          outcome: null,
          decidedAt: null,
        },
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

const remindCalls: string[] = [];
const extensionCalls: string[] = [];

async function fakeServices(page: Page) {
  remindCalls.length = 0;
  extensionCalls.length = 0;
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
    if (step === 'remind') {
      remindCalls.push(id);
      if (!order.requirementsRemindedAt) {
        order.requirementsRemindedAt = iso(Date.now());
        order.messages = [
          ...order.messages,
          {
            id: 'm-remind',
            authorRole: 'seller',
            authorName: order.sellerName,
            body: 'Please send your requirements so I can start this order.',
            createdAt: order.requirementsRemindedAt,
          },
        ];
      }
    }
    if (step === 'extension' && !parts[at + 3]) {
      const { dueAt, reason } = route.request().postDataJSON();
      const now = iso(Date.now());
      extensionCalls.push(`${id}:request`);
      Object.assign(order, {
        extensionRequestedAt: now,
        extensionDueAt: dueAt,
        extensionReason: reason || null,
        actions: ['message', 'deliver', 'link_task'],
        extensions: [
          ...order.extensions,
          {
            id: 'x-new',
            previousDueAt: order.dueAt,
            proposedDueAt: dueAt,
            reason,
            requestedAt: now,
            outcome: null,
            decidedAt: null,
          },
        ],
      });
      return route.fulfill(json(order));
    }
    if (step === 'extension') {
      const accept = parts[at + 3] === 'accept';
      extensionCalls.push(`${id}:${parts[at + 3]}`);
      const now = iso(Date.now());
      Object.assign(order, {
        dueAt: accept ? order.extensionDueAt : order.dueAt,
        extensionRequestedAt: null,
        extensionDueAt: null,
        extensionReason: null,
        actions: ['message'],
        extensions: order.extensions.map((x) => ({
          ...(x as object),
          outcome: accept ? 'accepted' : 'declined',
          decidedAt: now,
        })),
      });
      return route.fulfill(json(order));
    }
    if (step === 'requirements' && parts[at + 3] === 'skip') {
      const now = Date.now();
      Object.assign(order, {
        status: 'in_progress',
        requirementsSkippedAt: iso(now),
        dueAt: iso(now + order.deliveryDays * DAY),
        actions: ['message', 'deliver', 'link_task'],
      });
      return route.fulfill(json(order));
    }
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
      await expect(order.getByTestId('order-date-label')).toHaveText(
        'Waiting for brief'
      );
      await expect(order.getByTestId('order-due')).toHaveCount(0);
      await expect(order.getByTestId('order-countdown')).toHaveCount(0);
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
      await expect(order.getByTestId('order-date-label')).toHaveText(
        'Expected delivery'
      );
      await expect(order.getByTestId('order-countdown')).toBeVisible();
      await expect(
        order.locator('[data-testid="order-event"][data-kind="brief"]')
      ).toHaveCount(1);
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
        due.split(' ')[0].toUpperCase()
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

    test('seller: one reminder, then "Reminder sent"; Skip brief starts the clock', async ({
      page,
    }) => {
      await fakeServices(page);
      await page.goto('/order-lifecycle.html?id=o-remind-seller');
      const order = page.getByTestId('order-page');
      const remind = order.getByTestId('order-send-reminder');
      await expect(remind).toHaveText('Send reminder', { timeout: 30_000 });
      await expect(order.getByTestId('order-brief-waiting-text')).toHaveText(
        'Waiting for the buyer to fill out the brief.'
      );
      await shot(page, `order-seller-brief-waiting-${device}`);
      await remind.click();
      await expect(remind).toHaveText('Reminder sent');
      await expect(remind).toBeDisabled();
      await remind.click({ force: true });
      await expect(order.getByTestId('order-brief-waiting-text')).toHaveText(
        'A reminder was sent to provide the brief.'
      );
      const reminderRow = order.locator(
        '[data-testid="order-event"][data-kind="reminder"]'
      );
      await expect(reminderRow).toHaveCount(1);
      // Legacy rows: the actor, then what they did; the viewer reads "You".
      await expect(reminderRow).toContainText('You sent a brief reminder');
      await expect(
        order
          .locator('[data-testid="order-event"][data-kind="created"]')
          .getByTestId('order-event-actor')
      ).not.toHaveText('You');
      expect(remindCalls).toEqual(['o-remind-seller']);
      await shot(page, `order-seller-reminder-sent-${device}`);

      await order.getByTestId('order-skip-brief').click();
      await expect(order.getByTestId('order-date-label')).toHaveText(
        'Expected delivery'
      );
      await expect(order.getByTestId('order-brief-waiting')).toHaveCount(0);
      await expect(
        order.locator('[data-testid="order-event"][data-kind="skipped"]')
      ).toHaveCount(1);
      await expect(order.getByTestId('order-deliver-card')).toBeVisible();
      await shot(page, `order-seller-skipped-${device}`);
    });

    test('more time: the seller asks once, the buyer answers once', async ({
      page,
    }) => {
      await fakeServices(page);
      await page.goto('/order-lifecycle.html?id=o-extend-seller');
      const order = page.getByTestId('order-page');
      await order.getByTestId('order-extension-ask').click({ timeout: 30_000 });
      const send = order.getByTestId('order-extension-send');
      await expect(send).toBeDisabled();
      await order.getByRole('button', { name: 'New delivery date' }).click();
      const day = new Date(NOW + 3 * DAY).getDate();
      await page
        .locator('[data-corvu-calendar-cell] button:not([disabled])')
        .getByText(String(day), { exact: true })
        .first()
        .click();
      await order.getByTestId('order-extension-reason').fill('Reshoot needed.');
      await shot(page, `order-seller-extension-ask-${device}`);
      await send.click();
      await expect(order.getByTestId('order-extension-pending')).toContainText(
        'Waiting for Riley Moss to answer your request'
      );
      await expect(order.getByTestId('order-extension-ask')).toHaveCount(0);
      await expect(
        order.locator(
          '[data-testid="order-event"][data-kind="extensionRequested"]'
        )
      ).toContainText('You asked for more time, until');
      expect(extensionCalls).toEqual(['o-extend-seller:request']);
      await shot(page, `order-seller-extension-pending-${device}`);

      await page.goto('/order-lifecycle.html?id=o-extend-buyer');
      const buyer = page.getByTestId('order-page');
      await expect(buyer.getByTestId('order-extension-pending')).toContainText(
        'Northside Studio asked to move the delivery date',
        { timeout: 30_000 }
      );
      await expect(buyer).toContainText(
        'Reason: The location fell through; reshooting Friday.'
      );
      await shot(page, `order-buyer-extension-ask-${device}`);
      await buyer.getByTestId('order-extension-accept').click();
      await expect(buyer.getByTestId('order-extension')).toHaveCount(0);
      await expect(
        buyer.locator('[data-testid="order-event"][data-kind="extensionEnded"]')
      ).toContainText('You accepted the new delivery date');
      const moved = new Date(NOW + 3 * DAY)
        .toLocaleDateString('en-US', { month: 'short' })
        .toUpperCase();
      await expect(buyer.getByTestId('order-due')).toContainText(moved);
      expect(extensionCalls).toEqual([
        'o-extend-seller:request',
        'o-extend-buyer:accept',
      ]);
      await shot(page, `order-buyer-extension-accepted-${device}`);
    });

    test('deliveries are versions; revision rounds count to the cap', async ({
      page,
    }) => {
      await fakeServices(page);
      await page.goto('/order-lifecycle.html?id=o-review-seller');
      const order = page.getByTestId('order-page');
      // One rail, oldest first, as legacy's order activity.
      const versions = order.getByTestId('order-delivery');
      await expect(versions).toHaveCount(2, { timeout: 30_000 });
      await expect(versions.last()).toHaveAttribute('data-version', '2');
      await expect(
        order
          .locator('[data-testid="order-event"][data-kind="delivered"]')
          .last()
      ).toContainText('delivered version 2');
      await expect(
        versions.last().getByTestId('order-latest-version')
      ).toBeVisible();
      await expect(order.getByTestId('order-latest-version')).toHaveCount(1);
      expect(
        await order
          .getByTestId('order-event')
          .evaluateAll((rows) =>
            rows.map((row) => row.getAttribute('data-kind'))
          )
      ).toEqual([
        'created',
        'paid',
        'brief',
        'delivered',
        'revision',
        'delivered',
      ]);
      await expect(order.getByTestId('order-details-box')).toContainText(
        'Revision 1 of 2'
      );
      await expect(order.getByTestId('order-open-task')).toBeVisible();
      await shot(page, `order-seller-versions-${device}`);

      await page.goto('/order-lifecycle.html?id=o-cap-buyer');
      await expect(order.getByTestId('order-details-box')).toContainText(
        'Revision 2 of 2',
        { timeout: 30_000 }
      );
      await expect(order.getByTestId('order-no-revisions')).toHaveText(
        'No revisions left'
      );
      await expect(
        order.getByRole('button', { name: /Request (a )?revision/i })
      ).toHaveCount(0);
      // Legacy: the buyer sees the delivery complete on its own.
      await expect(order.getByTestId('order-date-label')).toHaveText(
        'Automatic completion in'
      );
      await expect(order.getByTestId('order-countdown')).toContainText('1d');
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
      await expect(panel.getByTestId('order-price')).toHaveText('$150');
      await expect(panel.getByTestId('order-details-box')).toContainText(
        'Revision 1 of 2'
      );
      await expect(panel.getByTestId('order-countdown')).toBeVisible();
      await expect(
        panel.locator('[data-testid="order-event"][data-kind="delivered"]')
      ).toContainText('delivered version 1');
      await expect(
        panel.locator('[data-testid="order-event"][data-tone="revision"]')
      ).not.toHaveCount(0);
      await expect(
        page
          .getByRole('region', { name: 'Task page task-wait' })
          .getByTestId('order-date-label')
      ).toHaveText('Waiting for brief');
      expect(await page.locator('main').innerText()).not.toMatch(
        /Priority|Urgent|High|Medium|Low\b/
      );
      await shot(page, `task-orders-${device}`);
    });
  });
}
