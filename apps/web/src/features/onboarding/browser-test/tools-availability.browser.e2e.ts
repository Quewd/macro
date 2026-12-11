import { expect, test } from '@playwright/test';
import { heading, openFixture } from './fixture-page';

const FEATURED = [
  'Linear',
  'Notion',
  'Slack',
  'PostHog',
  'Stripe',
  'GitHub',
  'Figma',
  'Intercom',
  'HubSpot',
  'Airtable',
  'QuickBooks',
  'Xero',
].map((name) => ({ slug: name.toLowerCase(), name, iconUrl: null }));

for (const viewport of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
]) {
  for (const [label, availability] of [
    ['none-set-up', { apps: false, github: false }],
    ['github-only', { apps: false, github: true }],
  ] as const) {
    test(`${viewport.name}: tools step with ${label}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openFixture(page, '/?view=flow&theme=cream', {
        catalog: FEATURED,
        toolAvailability: availability,
      });
      await page.evaluate(() =>
        localStorage.setItem(
          'onboarding-flow-step',
          JSON.stringify({
            user: window.onboardingFixture.world().viewer?.id,
            step: 'tools',
          })
        )
      );
      await page.reload();
      await expect(heading(page, 'Bring in your tools.')).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Linear, coming soon' })
      ).toBeDisabled();
      const github = availability.github
        ? page.getByRole('button', { name: 'Connect GitHub' })
        : page.getByRole('button', { name: 'GitHub, coming soon' });
      await expect(github).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Continue', exact: true })
      ).toBeEnabled();
      const dir = process.env.PROOF_DIR;
      if (dir)
        await page.screenshot({
          path: `${dir}/${viewport.name}-${label}.png`,
          fullPage: true,
        });
    });
  }
}
