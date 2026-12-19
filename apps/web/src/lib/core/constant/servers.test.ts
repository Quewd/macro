import { afterEach, describe, expect, it, vi } from 'vitest';
import { staticFileSizedUrl } from './servers';

describe('staticFileSizedUrl', () => {
  it.each([
    'data:image/png;base64,aW1hZ2U=',
    'blob:https://quewd.com/avatar-id',
  ])('preserves embedded or local image sources: %s', (url) => {
    expect(staticFileSizedUrl(url, 'small')).toBe(url);
  });

  it('requests a thumbnail for uploaded images', () => {
    expect(
      staticFileSizedUrl('https://static.quewd.com/file/avatar-id', 'small')
    ).toBe('https://static.quewd.com/file/avatar-id?size=320');
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('keeps browser image URLs proxied but gives the agent a fetchable hosted URL', async () => {
  vi.stubEnv('MODE', 'development');
  vi.stubEnv('VITE_DEV_PROXY', 'true');
  vi.stubEnv('VITE_LOCAL_SERVERS', '');
  vi.stubGlobal('location', { origin: 'https://localhost:3003' });
  vi.resetModules();
  const { staticFileIdEndpoint, staticFileReferenceEndpoint } = await import(
    './servers'
  );
  expect(staticFileIdEndpoint('test-image')).toBe(
    'https://localhost:3003/__macro_dev/static/file/test-image'
  );
  expect(staticFileReferenceEndpoint('test-image')).toBe(
    'https://static-file-service-dev.quewd.com/file/test-image'
  );
});

it('preserves local-stack image references for the local attachment resolver', async () => {
  vi.stubEnv('MODE', 'development');
  vi.stubEnv('VITE_DEV_PROXY', 'true');
  vi.stubEnv('VITE_LOCAL_SERVERS', 'ALL');
  vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', 'https://localhost:27709');
  vi.stubGlobal('location', new URL('https://localhost:3003'));
  vi.resetModules();
  const { staticFileReferenceEndpoint } = await import('./servers');
  expect(staticFileReferenceEndpoint('test-image')).toBe(
    'https://localhost:27709/static-file/file/test-image'
  );
});

// Only a self-contained local stack's proxy keeps instances' cookies apart.
// `run_dev` serves the same proxy origin without those rules, and a hosted
// build must never take the handoff even if local settings leaked into it.
it.each([
  {
    name: 'run_local / just stack',
    mode: 'development',
    servers: 'ALL',
    backend: 'same-origin',
    stack: 'true',
    page: 'https://localhost:28009/app/login',
    expected: true,
  },
  {
    name: 'run_dev',
    mode: 'development',
    servers: 'ALL',
    backend: 'same-origin',
    stack: undefined,
    page: 'https://localhost:28009/app/login',
    expected: false,
  },
  {
    name: 'no proxy origin',
    mode: 'development',
    servers: 'ALL',
    backend: undefined,
    stack: 'true',
    page: 'https://localhost:28009/app/login',
    expected: false,
  },
  {
    name: 'hosted dev services',
    mode: 'development',
    servers: '',
    backend: 'same-origin',
    stack: 'true',
    page: 'https://localhost:28009/app/login',
    expected: false,
  },
  {
    name: 'production',
    mode: 'production',
    servers: undefined,
    backend: undefined,
    stack: undefined,
    page: 'https://quewd.com/app/login',
    expected: false,
  },
  {
    name: 'production with leaked local settings',
    mode: 'production',
    servers: 'ALL',
    backend: 'same-origin',
    stack: 'true',
    page: 'https://quewd.com/app/login',
    expected: false,
  },
])(
  'reports a local stack proxy for $name',
  async ({ mode, servers, backend, stack, page, expected }) => {
    vi.stubEnv('MODE', mode);
    vi.stubEnv('VITE_LOCAL_SERVERS', servers);
    vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', backend);
    vi.stubEnv('VITE_LOCAL_STACK', stack);
    vi.stubGlobal('location', new URL(page));
    vi.resetModules();
    const { usesLocalStackProxy } = await import('./servers');
    expect(usesLocalStackProxy()).toBe(expected);
  }
);

// A packaged desktop release for a self-hosted stack talks to that stack's
// proxy by absolute URL, from a tauri://localhost page.
it('points a release build at its self-hosted backend origin', async () => {
  vi.stubEnv('MODE', 'production');
  vi.stubEnv('VITE_QUEWD_BACKEND_ORIGIN', 'https://v2-api.quewd.com/');
  vi.stubGlobal('location', new URL('tauri://localhost/app/login'));
  vi.resetModules();
  const { SERVER_HOSTS, SYNC_SERVICE_HOSTS, usesLocalStackProxy } =
    await import('./servers');
  expect(SERVER_HOSTS['auth-service']).toBe('https://v2-api.quewd.com/auth');
  expect(SERVER_HOSTS['cognition-service']).toBe(
    'https://v2-api.quewd.com/cognition'
  );
  expect(SERVER_HOSTS['connection-gateway']).toBe(
    'wss://v2-api.quewd.com/connection-gateway'
  );
  expect(SYNC_SERVICE_HOSTS).toEqual({
    worker: 'https://v2-api.quewd.com/sync',
    ws: 'wss://v2-api.quewd.com/sync',
  });
  expect(usesLocalStackProxy()).toBe(true);
});

it('ignores the release backend origin in development builds', async () => {
  vi.stubEnv('MODE', 'development');
  vi.stubEnv('VITE_LOCAL_SERVERS', '');
  vi.stubEnv('VITE_QUEWD_BACKEND_ORIGIN', 'https://v2-api.quewd.com');
  vi.stubGlobal('location', new URL('https://localhost:3003/app'));
  vi.resetModules();
  const { SERVER_HOSTS } = await import('./servers');
  expect(SERVER_HOSTS['auth-service']).not.toContain('v2-api.quewd.com');
});

// The server session is already ended by POST /auth/logout before the page
// leaves; a single-origin stack has no hosted identity-provider logout page,
// so signing out lands on this app's own sign-in page.
it('signs a single-origin stack out to the app sign-in page', async () => {
  vi.stubEnv('MODE', 'development');
  vi.stubEnv('VITE_LOCAL_SERVERS', 'ALL');
  vi.stubEnv('VITE_LOCAL_BACKEND_ORIGIN', 'same-origin');
  vi.stubEnv('VITE_LOCAL_STACK', 'true');
  vi.stubGlobal('location', new URL('http://localhost:3009/app/settings'));
  vi.resetModules();
  const { SERVER_HOSTS } = await import('./servers');
  expect(SERVER_HOSTS['auth-logout']).toBe('http://localhost:3009/app/login');
});
