import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const fixture = '/src/components/view-shell/browser-test/title-bar.html';

/** Room the window keeps for its traffic lights (`TRAFFIC_LIGHTS_INSET`). */
const LIGHTS_INSET = 78;
const ROW_HEIGHT = 44;

// Optional: where to save the crops and measurements as proof.
const proofDir = process.env.TITLE_BAR_PROOF_DIR;

type Box = { x: number; y: number; width: number; height: number };
const centreY = (box: Box) => box.y + box.height / 2;
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

async function box(page: Page, selector: string): Promise<Box> {
  const found = await page.locator(selector).first().boundingBox();
  expect(found, selector).toBeTruthy();
  return found!;
}

async function measure(page: Page, aside: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${fixture}?aside=${aside}`, { waitUntil: 'networkidle' });
  expect(errors).toEqual([]);
  await expect(page.locator('[data-desktop-title-bar]')).toBeVisible();
  // Let the controls publish where they end and the title row follow.
  await page.waitForTimeout(300);

  const lights = await Promise.all(
    [0, 1, 2].map((index) =>
      page.locator('[data-traffic-light]').nth(index).boundingBox()
    )
  );
  const lightsBox: Box = {
    x: 0,
    y: 0,
    width: Math.max(LIGHTS_INSET, ...lights.map((l) => l!.x + l!.width)),
    height: ROW_HEIGHT,
  };
  const controls: Record<string, Box> = {};
  for (const name of [
    'Show navigation',
    'Hide navigation',
    'Go Back',
    'Go Forward',
    'New chat',
  ]) {
    const button = page.getByRole('button', { name, exact: true });
    if (await button.count()) controls[name] = (await button.boundingBox())!;
  }
  const title = await box(page, '[data-title="split-1"]');
  const header = await box(page, '[data-view-shell-top-bar]');
  const firstRailItem = await box(page, '[data-rail-item]');
  const rightPanelRow = await box(page, '[data-right-panel-header]');
  const lightCentre = centreY(lights[0]!);
  const result = {
    aside,
    lightCentre,
    lightsBox,
    lights: lights.map((l) => ({ x: l!.x, y: l!.y, w: l!.width })),
    controls,
    title,
    header,
    firstRailItemTop: firstRailItem.y,
    rightPanelRow,
  };
  if (proofDir) {
    mkdirSync(join(proofDir, 'shots'), { recursive: true });
    await page.screenshot({
      path: join(proofDir, 'shots', `desktop-1440-${aside}-top-left.png`),
      clip: { x: 0, y: 0, width: 560, height: 140 },
    });
    await page.screenshot({
      path: join(proofDir, 'shots', `desktop-1440-${aside}-full-row.png`),
      clip: { x: 0, y: 0, width: 1440, height: 140 },
    });
    appendFileSync(
      join(proofDir, 'positions.jsonl'),
      `${JSON.stringify(result)}\n`
    );
  }
  return result;
}

for (const aside of ['none', 'collapsed', 'open']) {
  test(`one title row beside the traffic lights (navigation ${aside})`, async ({
    page,
  }) => {
    const m = await measure(page, aside);
    // The lights centre on the 44px row (within half a point, as Codex's).
    expect(Math.abs(m.lightCentre - ROW_HEIGHT / 2)).toBeLessThanOrEqual(0.5);

    // Nothing sits under the lights, and every control centres on them.
    const boxes = Object.values(m.controls);
    expect(boxes.length).toBeGreaterThanOrEqual(3);
    for (const control of [...boxes, m.title]) {
      expect(overlaps(control, m.lightsBox)).toBe(false);
    }
    for (const control of boxes) {
      expect(Math.abs(centreY(control) - m.lightCentre)).toBeLessThanOrEqual(
        0.5
      );
    }

    // Back and Forward always show, in a row, evenly spaced; New shows
    // only while the navigation is closed (Eric: "SHOW ONLY WHEN THE SIDE
    // PANEL IS CLOSED"). Closed, the toggle leads that row.
    if (aside === 'open') expect(m.controls['New chat']).toBeUndefined();
    else expect(m.controls['New chat']).toBeTruthy();
    const history = (
      aside === 'open'
        ? ['Go Back', 'Go Forward']
        : ['Go Back', 'Go Forward', 'New chat']
    ).map((name) => m.controls[name]!);
    const row = aside === 'open' ? history : boxes;
    const lefts = row.map((b) => b.x);
    const steps = lefts.slice(1).map((x, i) => x - lefts[i]!);
    for (const step of steps) expect(step).toBeCloseTo(steps[0]!, 0);
    expect(boxes.map((b) => b.x)).toEqual(
      [...boxes.map((b) => b.x)].sort((a, b) => a - b)
    );
    // Open, they end at the navigation's edge line (Codex), the toggle
    // staying beside the lights.
    if (aside === 'open') {
      const edge = await page.evaluate(() => {
        const nav = document.querySelector('[data-view-shell-aside]')!;
        return (
          nav.closest('[data-resize-panel]') ?? nav
        ).getBoundingClientRect().right;
      });
      const last = m.controls['Go Forward']!;
      expect(edge - (last.x + last.width)).toBeCloseTo(10, 0);
      expect(m.controls['Hide navigation']!.x).toBeCloseTo(90, 0);
    }

    // The page's title row shares the row and starts past the controls.
    expect(Math.abs(centreY(m.header) - m.lightCentre)).toBeLessThanOrEqual(
      0.5
    );
    const controlsEnd = Math.max(...boxes.map((b) => b.x + b.width));
    expect(m.title.x).toBeGreaterThan(controlsEnd);

    // The third panel's row is the same row.
    expect(
      Math.abs(centreY(m.rightPanelRow) - m.lightCentre)
    ).toBeLessThanOrEqual(0.5);

    // The rail starts below the row.
    expect(m.firstRailItemTop).toBeGreaterThanOrEqual(ROW_HEIGHT);
  });
}

test('a split swapped into first place starts its title past the controls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${fixture}?aside=none&splits=2`, {
    waitUntil: 'networkidle',
  });
  await page.waitForTimeout(300);
  const controls = await box(page, '[data-title-bar-controls]');
  const controlsEnd = controls.x + controls.width;
  expect((await box(page, '[data-title="split-1"]')).x).toBeGreaterThan(
    controlsEnd
  );

  // Swapped at the same width: the second split now starts at the rail.
  await page.evaluate(() => window.swapSplits());
  await page.waitForTimeout(300);
  const title = await box(page, '[data-title="split-2"]');
  const header = await box(
    page,
    '[data-split-id="split-2"] [data-view-shell-top-bar]'
  );
  expect(header.x).toBeLessThan(controlsEnd);
  expect(title.x).toBeGreaterThan(controlsEnd);
  if (proofDir)
    await page.screenshot({
      path: join(proofDir, 'shots', 'desktop-1440-swapped-top-left.png'),
      clip: { x: 0, y: 0, width: 560, height: 140 },
    });
});

test('full screen hides the lights: the controls and title move to the edge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${fixture}?aside=collapsed`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  const toggle = page.getByRole('button', { name: 'Show navigation' });
  expect((await toggle.boundingBox())!.x).toBeGreaterThanOrEqual(LIGHTS_INSET);

  await page.evaluate(() => window.setFullscreen(true));
  await page.waitForTimeout(300);
  await expect(page.locator('[data-traffic-light]')).toHaveCount(0);
  expect((await toggle.boundingBox())!.x).toBeLessThan(LIGHTS_INSET);
  const controls = await box(page, '[data-title-bar-controls]');
  const title = await box(page, '[data-title="split-1"]');
  expect(title.x).toBeGreaterThan(controls.x + controls.width);
  if (proofDir)
    await page.screenshot({
      path: join(proofDir, 'shots', 'desktop-1440-fullscreen-top-left.png'),
      clip: { x: 0, y: 0, width: 560, height: 140 },
    });

  // Leaving full screen brings the lights' room back.
  await page.evaluate(() => window.setFullscreen(false));
  await page.waitForTimeout(300);
  expect((await toggle.boundingBox())!.x).toBeGreaterThanOrEqual(LIGHTS_INSET);
});

test('Back and Forward follow the edge line; New shows only while the navigation is closed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${fixture}?aside=open`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  const right = async (name: string) => {
    const b = (await page
      .getByRole('button', { name, exact: true })
      .boundingBox())!;
    return b.x + b.width;
  };
  const newChat = page.getByRole('button', { name: 'New chat', exact: true });
  const open = await right('Go Forward');
  await expect(newChat).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Hide navigation', exact: true })
    .click();
  await page.waitForTimeout(500);
  // Closed: New is back, beside Forward, beside the toggle.
  await expect(newChat).toBeVisible();
  const toggle = (await page
    .getByRole('button', { name: 'Show navigation', exact: true })
    .boundingBox())!;
  expect(await right('Go Forward')).toBeLessThan(open);
  expect(await right('New chat')).toBeCloseTo(
    toggle.x + toggle.width + 3 * 29,
    0
  );
  await page
    .getByRole('button', { name: 'Show navigation', exact: true })
    .click();
  await page.waitForTimeout(500);
  await expect(newChat).toHaveCount(0);
  expect(await right('Go Forward')).toBeCloseTo(open, 0);
});
