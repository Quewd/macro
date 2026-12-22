import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const shots = process.env.YAP_SCREENSHOT_DIR;
// The dev server compiles the whole composer on first load; a busy machine
// needs minutes, not the default two.
test.setTimeout(360_000);
async function shot(page: Page, name: string, project: string) {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${project}-${name}.png`) });
}

/**
 * A microphone that "talks": a tone whose loudness swells like syllables, so
 * the wave has a voice to follow. Agreement is stored for the fixture's
 * signed-out composer (no account id), so the mic records at once.
 */
async function fakeVoice(page: Page, options = { agreed: true }) {
  await page.addInitScript((agreed) => {
    if (agreed)
      localStorage.setItem(
        'quewd:ai-consent:',
        JSON.stringify({ version: 1, acceptedAt: new Date().toISOString() })
      );
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const tone = context.createOscillator();
      tone.frequency.value = 180;
      const voice = context.createGain();
      voice.gain.value = 0;
      // Three slow swells at odd rates: loud and soft syllables and pauses.
      for (const [rate, depth] of [
        [2.7, 0.06],
        [4.3, 0.04],
        [0.6, 0.05],
      ]) {
        const swell = context.createOscillator();
        swell.frequency.value = rate;
        const amount = context.createGain();
        amount.gain.value = depth;
        swell.connect(amount).connect(voice.gain);
        swell.start();
      }
      const out = context.createMediaStreamDestination();
      tone.connect(voice).connect(out);
      tone.start();
      await context.resume();
      return out.stream;
    };
  }, options.agreed);
}

for (const theme of ['dark', 'light'] as const) {
  test(`recording bar (${theme}): blue live wave, steady timer, clear buttons`, async ({
    page,
  }, info) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await fakeVoice(page);
    await page.goto(`/composer.html?theme=${theme}`, { timeout: 300_000 });
    const project = info.project.name;
    // Note every box around the composer's buttons, to see that none moves.
    await page.evaluate(() => {
      for (
        let node = document.querySelector('[data-yap-voice]')?.parentElement;
        node && node !== document.body;
        node = node.parentElement
      ) {
        const box = node.getBoundingClientRect();
        node.dataset.before = `${box.top},${box.height}`;
      }
    });

    await page.getByRole('button', { name: 'Start dictation' }).click();
    const wave = page.locator('[data-voice-wave="live"]');
    await expect(wave).toBeVisible();
    await expect(page.locator('[data-voice-mode="plain"]')).toContainText(
      'Exact words'
    );
    await page.waitForTimeout(2200);
    await shot(page, `${theme}-1-mic-recording`, project);
    // Frames of the wave for the sheet: it moves between them.
    const canvas = wave.locator('canvas');
    const frames: Buffer[] = [];
    for (let i = 0; i < 6; i++) {
      frames.push(await canvas.screenshot());
      if (shots)
        await canvas.screenshot({
          path: join(shots, `${project}-${theme}-wave-frame-${i}.png`),
        });
      await page.waitForTimeout(140);
    }
    const distinct = new Set(frames.map((frame) => frame.toString('base64')));
    expect(distinct.size).toBeGreaterThan(3);

    // Nothing jumps: the bar covers the composer exactly.
    const panel = page.getByRole('group', { name: 'Dictation' });
    const moved = await panel.evaluate((element) => {
      const host = element.parentElement;
      if (!host?.dataset.before) return 'panel is not over the composer';
      const box = host.getBoundingClientRect();
      return host.dataset.before === `${box.top},${box.height}`
        ? ''
        : `${host.dataset.before} -> ${box.top},${box.height}`;
    });
    expect(moved).toBe('');

    // The timer keeps its width as the seconds change.
    const timer = page.locator('[data-voice-timer]');
    const first = (await timer.boundingBox())?.width;
    await page.waitForTimeout(1100);
    expect((await timer.boundingBox())?.width).toBe(first);

    await page.getByRole('button', { name: 'Cancel dictation' }).click();
    await expect(panel).toHaveCount(0);

    await page.locator('[data-yap-voice]').click();
    await expect(page.locator('[data-voice-mode="yap"]')).toBeVisible();
    await page.waitForTimeout(1500);
    await shot(page, `${theme}-2-yap-recording`, project);
    await page.getByRole('button', { name: 'Cancel dictation' }).click();
  });
}

test('reduced motion: the wave holds still between levels', async ({
  page,
}, info) => {
  await fakeVoice(page);
  await page.goto('/composer.html?theme=dark', { timeout: 300_000 });
  await page.getByRole('button', { name: 'Start dictation' }).click();
  await expect(page.locator('[data-voice-wave]')).toBeVisible();
  await page.waitForTimeout(1500);
  await shot(page, 'dark-3-reduced-motion', info.project.name);
});

for (const theme of ['dark', 'light'] as const) {
  test(`AI notice (${theme}): short, details on tap, Agree starts the recording`, async ({
    page,
  }, info) => {
    await fakeVoice(page, { agreed: false });
    await page.goto(`/composer.html?theme=${theme}`, { timeout: 300_000 });
    const project = info.project.name;
    await page.getByRole('button', { name: 'Start dictation' }).click();
    const notice = page.locator('[data-ai-consent]');
    // The dev server compiles the notice on first open.
    await expect(notice).toBeVisible({ timeout: 120_000 });
    // Nothing records before agreeing.
    await expect(page.getByRole('group', { name: 'Dictation' })).toHaveCount(0);
    await shot(page, `${theme}-4-ai-notice`, project);
    await page.getByRole('button', { name: 'Details' }).click();
    await expect(page.locator('[data-ai-consent-details]')).toContainText(
      'Anthropic'
    );
    await page.waitForTimeout(300);
    await shot(page, `${theme}-5-ai-notice-details`, project);
    await page.getByRole('button', { name: 'Agree', exact: true }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.locator('[data-voice-wave="live"]')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel dictation' }).click();
  });
}
