import { mkdirSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// Kinds with a shipped mark wear it; OpenCode and OpenClaw have none yet and
// wear their initial.
const MARKED = ['Claude Code', 'Codex (ChatGPT)', 'Hermes'];
const LETTERED = ['OpenCode', 'OpenClaw'];
const shots = process.env.AGENT_SHOTS;

async function mockServices(page: Page) {
  // Never reach a real service; the selector reads only the model catalog.
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) =>
    route.fulfill({ status: 404, json: {} })
  );
  await page.route('**/agent-models/load', (route) =>
    route.fulfill({
      json: {
        status: 'available',
        currentModel: 'chat-default',
        models: [{ id: 'chat-default', name: 'Chat Default' }],
      },
    })
  );
  await page.route('**/agent-capabilities/discover', (route) =>
    route.fulfill({ json: { configOptions: [] } })
  );
}

test('on an iPad the agent list offers every local agent with its logo', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  test.skip(info.project.name !== 'tablet', 'iPad only');
  await page.setViewportSize({ width: 1180, height: 820 });
  await mockServices(page);
  await page.goto('/?compact', { timeout: 120_000 });
  await page.getByRole('textbox').tap();
  const chat = page.getByRole('radio', { name: 'Chat' });
  await page.getByRole('group').filter({ has: chat }).last().tap();
  await page
    .getByRole('button', { name: 'Choose an agent or model' })
    .first()
    .tap();
  // The card names the current agent or model first; its name opens the list.
  await page
    .locator('[role=dialog]')
    .getByRole('button', { name: /Chat Default|Quewd|Cursor/ })
    .first()
    .tap();
  const seeAll = page.getByRole('button', { name: 'See all' });
  if (await seeAll.count()) await seeAll.first().tap();
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/ipad-1180-agent-list.png` });
  }
  console.log('LIST', (await page.locator('body').innerText()).slice(0, 1500));
  const marks: string[] = [];
  for (const name of [...MARKED, ...LETTERED]) {
    const label = page.getByText(name, { exact: true }).first();
    await expect(label, `${name} is listed`).toBeVisible();
    const row = label.locator('xpath=ancestor::button[1]');
    const svg = row.locator('svg');
    if (MARKED.includes(name)) {
      await expect(svg.first(), `${name} has a mark`).toBeVisible();
      marks.push(`${name}: mark`);
    } else {
      await expect(svg, `${name} has no mark to show`).toHaveCount(0);
      marks.push(`${name}: initial`);
    }
  }
  console.log('MARKS', marks.join(' | '));
});
