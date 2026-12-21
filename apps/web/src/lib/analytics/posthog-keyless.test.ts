import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Quewd ships without a PostHog project key. The real posthog-js (not a mock)
// must then stay inert: no init, no script, and nothing sent anywhere, even
// while the app tracks, identifies, resets and reads flags as usual.

vi.mock('@core/constant/featureFlags', () => ({
  DEV_MODE_ENV: false,
  LOCAL_ONLY: false,
  PROD_MODE_ENV: true,
}));

type Sent = { via: string; url: string };

function watchNetwork() {
  const sent: Sent[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      sent.push({ via: 'fetch', url: String(input) });
      return Promise.resolve(new Response('{}'));
    })
  );
  const open = vi
    .spyOn(XMLHttpRequest.prototype, 'open')
    .mockImplementation(function (_method: string, url: string | URL) {
      sent.push({ via: 'xhr', url: String(url) });
    });
  const send = vi
    .spyOn(XMLHttpRequest.prototype, 'send')
    .mockImplementation(() => {});
  Object.defineProperty(navigator, 'sendBeacon', {
    configurable: true,
    value: vi.fn((url: string) => {
      sent.push({ via: 'beacon', url });
      return true;
    }),
  });
  vi.stubGlobal(
    'WebSocket',
    vi.fn((url: string) => {
      sent.push({ via: 'websocket', url });
    })
  );
  return { sent, open, send };
}

function scriptsAdded() {
  return [...document.querySelectorAll('script[src]')].map(
    (script) => (script as HTMLScriptElement).src
  );
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_POSTHOG_API_KEY', '');
  vi.stubEnv('VITE_GA_ID', '');
  vi.stubEnv('VITE_GTM_ID', '');
  vi.stubEnv('VITE_GOOGLE_ADS_ID', '');
  vi.stubEnv('VITE_META_PIXEL_ID', '');
  localStorage.clear();
});

afterEach(() => {
  document.head.replaceChildren();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('PostHog without a project key', () => {
  it('never starts PostHog and sends nothing while the app uses analytics', async () => {
    vi.useFakeTimers();
    const { sent } = watchNetwork();
    const { PostHog } = await import('posthog-js');
    const init = vi.spyOn(PostHog.prototype, 'init');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const { analytics } = await import('./analytics');

    analytics.initializeProviders();
    analytics.pageView('Home');
    analytics.track('test_event', { a: 1 });
    analytics.identify('user-1', { email: 'person@example.com', os: 'mac' });
    analytics.setPlanProperties('active');
    analytics.setInterfaceLanguage('en');
    analytics.setTeamGroup({ id: 't1', name: 'Team', enterprise: false });
    analytics.clearTeamGroup();
    analytics.reset();
    analytics.posthog.isFeatureEnabled('any-flag');
    analytics.posthog.captureException(new Error('boom'));

    // Flush any batching timers PostHog might have queued.
    vi.runAllTimers();

    expect(init).not.toHaveBeenCalled();
    expect(analytics.posthog.__loaded).toBeFalsy();
    expect(sent).toEqual([]);
    expect(scriptsAdded()).toEqual([]);
  });

  it('starts PostHog when a key is set (guards the test above)', async () => {
    vi.stubEnv('VITE_POSTHOG_API_KEY', 'test-key');
    watchNetwork();
    const { PostHog } = await import('posthog-js');
    const init = vi
      .spyOn(PostHog.prototype, 'init')
      .mockImplementation(function (this: InstanceType<typeof PostHog>) {
        return this;
      });

    const { analytics } = await import('./analytics');

    expect(init).toHaveBeenCalledWith('test-key', expect.any(Object));
    expect(analytics).toBeDefined();
  });
});
