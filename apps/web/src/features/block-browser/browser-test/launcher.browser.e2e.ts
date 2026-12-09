import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const SHOTS = process.env.BROWSER_PANEL_SCREENSHOT_DIR;

function split(page: Page, id: 'left' | 'right') {
  return page.locator(`[data-split="${id}"]`);
}

/** Picks "Agent chat" in a split's launcher, then the agent. */
async function startChat(
  page: Page,
  id: 'left' | 'right',
  agent: string,
  shot?: string
) {
  const pane = split(page, id);
  await pane.getByRole('button', { name: 'Agent chat' }).click();
  if (shot) {
    await expect(page.getByRole('menuitem', { name: agent })).toBeVisible();
    mkdirSync(SHOTS as string, { recursive: true });
    await page.screenshot({ path: join(SHOTS as string, shot) });
  }
  // The agent menu opens in a portal, above every split.
  await page.getByRole('menuitem', { name: agent }).click();
}

// The first load compiles the agents composer's modules.
test.setTimeout(240_000);

test.beforeEach(({ isMobile }) => {
  test.skip(isMobile, 'Splits side by side are a desktop layout.');
});

test('two agent chats side by side, each started from its own launcher', async ({
  page,
}, info) => {
  await page.goto('/launcher.html', { waitUntil: 'commit' });
  await expect(
    split(page, 'right').getByPlaceholder('Search files or enter a URL')
  ).toBeVisible({
    timeout: 180_000,
  });

  await startChat(
    page,
    'left',
    'Claude Code',
    SHOTS ? `${info.project.name}-launcher-agent-chat-menu.png` : undefined
  );
  await startChat(page, 'right', 'Codex');

  const contents = await page.evaluate(() => window.splitContents);
  expect(contents.left).toMatchObject({
    id: 'agents',
    params: {
      agentPage: 'new',
      composerAgentId: 'bot-claude-code',
      composerMode: 'code',
    },
  });
  expect(contents.right).toMatchObject({
    id: 'agents',
    params: {
      agentPage: 'new',
      composerAgentId: 'bot-codex',
      composerMode: 'code',
    },
  });
  // Each split runs its own new conversation with the agent it picked.
  await expect(
    split(page, 'left').getByText('Claude Code').first()
  ).toBeVisible();
  await expect(split(page, 'right').getByText('Codex').first()).toBeVisible();

  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({
      path: join(SHOTS, `${info.project.name}-two-agent-chats.png`),
    });
  }
});
