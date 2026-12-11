import { describe, expect, it } from 'vitest';
import { onboardingToolOffer, orderOnboardingTools } from './tools';

const tools = (slugs: string[]) => slugs.map((slug) => ({ slug }));

describe('onboarding tool ordering', () => {
  it('puts the three pinned apps, startup apps, and business apps before infrastructure', () => {
    expect(
      orderOnboardingTools(
        tools([
          'supabase',
          'mysql',
          'quickbooks',
          'stripe',
          'notion',
          'slack',
          'posthog',
          'linear',
          'github',
          'shopify',
          'unknown_app',
        ])
      ).map((tool) => tool.slug)
    ).toEqual([
      'linear',
      'notion',
      'slack',
      'posthog',
      'stripe',
      'github',
      'quickbooks',
      'shopify',
      'supabase',
      'mysql',
      'unknown_app',
    ]);
  });

  it('deduplicates promoted apps and later pages, and hides only excluded Google apps', () => {
    expect(
      orderOnboardingTools(
        tools([
          'slack',
          'linear',
          'stripe',
          'gmail',
          'google_sheets',
          'google_drive',
          'google_calendar',
          'slack',
          'linear',
          'stripe',
          'mysql',
          'mysql',
        ])
      ).map((tool) => tool.slug)
    ).toEqual([
      'linear',
      'slack',
      'stripe',
      'google_sheets',
      'google_drive',
      'mysql',
    ]);
  });
});

describe('onboarding tool offer', () => {
  const ready = (apps: boolean, github: boolean) =>
    ({ t: 'ready', value: { apps, github } }) as const;

  it('offers GitHub on the account link and other tools on the catalog', () => {
    expect(onboardingToolOffer('github', ready(false, true))).toBe('offered');
    expect(onboardingToolOffer('linear', ready(false, true))).toBe(
      'comingSoon'
    );
    expect(onboardingToolOffer('github', ready(true, false))).toBe(
      'comingSoon'
    );
    expect(onboardingToolOffer('linear', ready(true, false))).toBe('offered');
  });

  it('never offers a tool it cannot confirm', () => {
    expect(onboardingToolOffer('linear', { t: 'loading' })).toBe('checking');
    expect(onboardingToolOffer('linear', { t: 'error' })).toBe('comingSoon');
  });
});
