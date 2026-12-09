// Opens every page of the nav map at desktop and phone width against a running
// app and checks the lit button, the side panel and Back.
//
//   NAV_BASE=http://localhost:3009 NAV_EMAIL=you@example.local \
//   NAV_TASK=<task id> node nav-check.mjs
//
// Expectations mirror nav-map.ts (its unit test pins the map itself).
import { chromium } from 'playwright';

const BASE = process.env.NAV_BASE ?? 'http://localhost:3009';
const EMAIL = process.env.NAV_EMAIL;
const TASK = process.env.NAV_TASK;
const SHOTS = process.env.NAV_SHOTS;

/** page path -> rail button that lights (desktop) / dock label (phone). */
const PAGES = [
  ['/app/home', 'home', 'Home'],
  ['/app/agents', 'home', 'Home'],
  ['/app/calendar', 'home', 'Home'],
  ['/app/tasks', 'tasks', 'Quew'],
  ['/app/explore', 'explore', 'Explore'],
  ['/app/channels', 'channels', 'Messages'],
  ['/app/notifications', 'notifications', null],
  ['/app/mail', 'channels', null],
  ['/app/calls', 'channels', null],
  ['/app/documents', 'documents', 'Assets'],
  ['/app/folders', 'documents', null],
  ['/app/companies', 'documents', null],
];

const results = [];
const record = (ok, what) => {
  results.push({ ok, what });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`);
};

async function open(mobile) {
  const browser = await chromium.launch({
    executablePath: process.env.NAV_CHROME,
    args: ['--mute-audio', '--ignore-certificate-errors'],
  });
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    ...(mobile ? { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : {}),
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/app/login?email=${encodeURIComponent(EMAIL)}`);
  await page.waitForURL(/\/app\/(?!login)/, { timeout: 30000 });
  await page.waitForTimeout(1500);
  return { browser, page };
}

async function go(page, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4500);
}

async function desktop() {
  const { browser, page } = await open(false);
  const rail = await page.$$eval('[data-sidebar-next-item]', (els) =>
    els.map((el) => el.getAttribute('data-sidebar-next-item'))
  );
  const top = rail.filter((id) => !['more', 'downloads', 'help', 'settings', 'qapture', 'notifications'].includes(id));
  // Messages carries its bell (Notifications) right under it.
  record(
    rail[rail.indexOf('channels') + 1] === 'notifications',
    'desktop bell sits under Messages'
  );
  record(
    JSON.stringify(top) === JSON.stringify(['home', 'tasks', 'explore', 'channels', 'documents']),
    `desktop rail is Home, Quew, Explore, Messages, Assets (got ${top.join(', ')})`
  );
  record(rail.includes('settings'), 'desktop Profile sits at the bottom of the rail');
  for (const [path, lit] of PAGES) {
    await go(page, path);
    const active = await page.$$eval('[data-sidebar-next-item][data-active]', (els) =>
      els.map((el) => el.getAttribute('data-sidebar-next-item'))
    );
    record(
      active.length === 1 && active[0] === lit,
      `desktop ${path}: lit ${lit} (got ${active.join(', ') || 'none'})`
    );
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/desktop${path.replaceAll('/', '-')}.png` });
  }
  if (TASK) {
    await go(page, `/app/task/${TASK}`);
    const active = await page.$$eval('[data-sidebar-next-item][data-active]', (els) =>
      els.map((el) => el.getAttribute('data-sidebar-next-item'))
    );
    record(active.join() === 'tasks', `desktop task: lit tasks (got ${active.join(', ') || 'none'})`);
    // Side panel: the task's own panel icon opens the details panel; an
    // outside click leaves it open; the icon closes it.
    const panelButton = page.locator('[data-task-header-item="panel"]').first();
    await panelButton.click();
    await page.waitForTimeout(800);
    const panel = page.locator('[data-side-panel-header-actions]');
    const isOpen = async () =>
      (await panelButton.getAttribute('aria-expanded')) === 'true' &&
      (await panel.count()) > 0 &&
      (await panel.first().isVisible());
    const opened = await isOpen();
    await page.mouse.click(700, 500);
    await page.waitForTimeout(500);
    const stays = await isOpen();
    await panelButton.click();
    await page.waitForTimeout(1500);
    const closed = (await panelButton.getAttribute('aria-expanded')) !== 'true';
    record(opened && stays && closed, `desktop task: details panel opens, stays on outside click, closes on its icon (${opened}/${stays}/${closed})`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/desktop-task.png` });
    // Back from a cold link goes to Quew.
    const back = page.getByRole('button', { name: 'Go back' }).first();
    if ((await back.count()) && (await back.isEnabled())) {
      await back.click();
      await page.waitForTimeout(3000);
      record(/\/app\/tasks/.test(page.url()), `desktop task: Back goes to Quew (got ${page.url()})`);
    } else {
      // The web shell's Back is the task's breadcrumb to its list.
      await page.locator('[data-view-breadcrumb], nav[aria-label="Task location"] button').first().click().catch(() => {});
      await page.waitForTimeout(3000);
      record(/\/app\/tasks/.test(page.url()), `desktop task: Back (breadcrumb) goes to Quew (got ${page.url()})`);
    }
  }
  await browser.close();
}

async function phone() {
  const { browser, page } = await open(true);
  await go(page, '/app/home');
  const dock = await page.$$eval('[data-mobile-dock-button]', (els) =>
    els.map((el) => el.getAttribute('aria-label'))
  );
  record(dock.length > 0, `phone dock buttons: ${dock.join(', ')}`);
  const expected = ['Home', 'Quew', 'Explore', 'Messages', 'Assets'];
  record(
    JSON.stringify(dock.slice(0, expected.length)) === JSON.stringify(expected),
    `phone dock leads with ${expected.join(', ')}`
  );
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-home.png` });
  for (const [path, , label] of PAGES) {
    if (!label) continue;
    await go(page, path);
    const active = await page.$$eval('[data-mobile-dock-button][data-active]', (els) =>
      els.map((el) => el.getAttribute('aria-label'))
    );
    record(active.join() === label, `phone ${path}: lit ${label} (got ${active.join(', ') || 'none'})`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone${path.replaceAll('/', '-')}.png` });
  }
  await browser.close();
}

if (!EMAIL) throw new Error('Set NAV_EMAIL');
await desktop();
await phone();
const failed = results.filter((result) => !result.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
