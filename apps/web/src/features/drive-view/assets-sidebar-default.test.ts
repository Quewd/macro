import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  enableDriveRedesign,
  isFeatureEnabled,
} from '@core/constant/featureFlags';
import { describe, expect, it, vi } from 'vitest';

// PostHog has no answer: Eric's built app has no remote flag for this.
vi.mock('@app/lib/analytics', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return {
    ...real,
    analytics: { posthog: { isFeatureEnabled: () => undefined } },
  };
});

/** The enableDriveRedesign definition, as written in featureFlags.ts. */
function redesignFlagSource() {
  const source = readFileSync(
    resolve(process.cwd(), 'src/lib/core/constant/featureFlags.ts'),
    'utf8'
  );
  const match = source.match(
    /export const enableDriveRedesign = defineFlag\(\{([\s\S]*?)\}\);/
  );
  if (!match) throw new Error('enableDriveRedesign definition not found');
  return match[1];
}

describe('Assets opens the categories sidebar (Clients, Projects, ...)', () => {
  it('in a built app too, not only under the dev server', () => {
    // Vitest runs with LOCAL_ONLY on, so read the definition: its default
    // must not hang on LOCAL_ONLY (off in the app Eric runs) or on PostHog.
    expect(redesignFlagSource()).toMatch(/default:\s*true\s*,/);
  });

  it('is on without an env override or a PostHog answer', () => {
    expect(import.meta.env.VITE_ENABLE_DRIVE_REDESIGN).toBeUndefined();
    expect(enableDriveRedesign.override).toBe(true);
    expect(isFeatureEnabled(enableDriveRedesign)).toBe(true);
  });
});
