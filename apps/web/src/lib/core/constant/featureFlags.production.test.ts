import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@app/lib/analytics', () => ({
  analytics: { posthog: { isFeatureEnabled: () => undefined } },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

/**
 * Flags on in the development build that stay off in production, each for the
 * reason its definition gives.
 */
const DEV_ONLY = new Set([
  // A mock over invented people; "never on outside dev builds".
  'ENABLE_TEAMMATE_PEOPLE',
  // "On in dev only until a real send has passed on dev."
  'enableCalendarInvitationForward',
  // "On in dev only until a real Google import has passed on dev."
  'enableCalendarAddSharedEvent',
  // A debug readout of the time to first token.
  'ENABLE_TTFT',
]);

const MODE_CONSTANTS = new Set(['LOCAL_ONLY', 'DEV_MODE_ENV', 'PROD_MODE_ENV']);

/** The flags a build of `mode` turns on by default, against the Quewd stack. */
async function flagsOn(mode: 'development' | 'production') {
  vi.stubEnv('MODE', mode);
  vi.stubEnv('VITE_LOCAL_SERVERS', 'ALL');
  vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', 'same-origin');
  vi.stubEnv('VITE_LOCAL_STACK', 'true');
  vi.stubGlobal('location', new URL('http://localhost:3009/app'));
  vi.resetModules();
  const flags: Record<string, unknown> = await import('./featureFlags');
  const on = new Set<string>();
  for (const [name, value] of Object.entries(flags)) {
    if (MODE_CONSTANTS.has(name)) continue;
    if (value === true) on.add(name);
    else if (value && typeof value === 'object') {
      if ('override' in value && value.override === true) on.add(name);
      if ('enabled' in value && value.enabled === true) on.add(name);
    }
  }
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  return on;
}

// Production is what people use, so it shows what the development build
// shows, minus the flags above.
it('turns on in production every flag the development build has on', async () => {
  const development = await flagsOn('development');
  const production = await flagsOn('production');

  const expected = [...development].filter((name) => !DEV_ONLY.has(name));
  expect([...production].sort()).toEqual(expected.sort());
  for (const name of DEV_ONLY) expect(development.has(name)).toBe(true);
});
