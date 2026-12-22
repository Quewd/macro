import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@app/lib/analytics', () => ({
  analytics: { posthog: { isFeatureEnabled: () => undefined } },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

// A Quewd stack build (local or the cloud server) is a development-mode
// bundle, but its server decides agent teammates from the real flag and
// refuses when it is off (403 on /auth/team_agents). The client must not
// assume "on in dev" there, or every Team page asks and gets refused.
it('leaves agent teammates to the real flag on a single-origin stack', async () => {
  vi.stubEnv('MODE', 'development');
  vi.stubEnv('VITE_LOCAL_SERVERS', 'ALL');
  vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', 'same-origin');
  vi.stubEnv('VITE_LOCAL_STACK', 'true');
  vi.stubGlobal('location', new URL('http://localhost:3009/app/settings'));
  vi.resetModules();
  const { enableAgentTeammates } = await import('./featureFlags');
  expect(enableAgentTeammates.override).toBeUndefined();
});

it('keeps agent teammates on by default for hosted dev services', async () => {
  vi.stubEnv('MODE', 'development');
  vi.stubEnv('VITE_LOCAL_SERVERS', '');
  vi.stubGlobal('location', new URL('https://localhost:3003/app'));
  vi.resetModules();
  const { enableAgentTeammates } = await import('./featureFlags');
  expect(enableAgentTeammates.override).toBe(true);
});

// Routine suggestions are on: a Quewd stack's scheduler (local or the cloud
// server, which runs as `local`) has them on for everyone
// (agent_harness_service scheduling.rs, LocalDefaults).
it('turns routine suggestions on for a single-origin stack', async () => {
  vi.stubEnv('MODE', 'development');
  vi.stubEnv('VITE_LOCAL_SERVERS', 'ALL');
  vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', 'same-origin');
  vi.stubEnv('VITE_LOCAL_STACK', 'true');
  vi.stubGlobal('location', new URL('http://localhost:3009/app/onboarding'));
  vi.resetModules();
  const { enableRoutineSuggestions } = await import('./featureFlags');
  expect(enableRoutineSuggestions.override).toBe(true);
});
