/** @vitest-environment jsdom */

import { render } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  tauri: false,
  loginCookie: true,
  navigate: vi.fn(),
  reloadApp: vi.fn(),
  clear: vi.fn(),
  invalidateUserInfo: vi.fn(),
}));

vi.mock('@app/constants/routerBase', () => ({
  ROUTER_BASE: '/app',
  ROUTER_BASE_CONCAT: '/app/',
  toBaseRelative: (path: string) => path.replace(/^\/app/, '') || '/',
}));
vi.mock('@app/observability/reload', () => ({ reloadApp: mocks.reloadApp }));
vi.mock('@core/auth/logout', () => ({ clearLocalAuthSession: mocks.clear }));
vi.mock('@core/util/cookies', () => ({
  hasLoginCookie: () => mocks.loginCookie,
}));
vi.mock('@core/util/platform', async (original) => ({
  ...(await original<typeof import('@core/util/platform')>()),
  isTauri: () => mocks.tauri,
}));
vi.mock('@core/mobile/native-network-status', () => ({
  getNativeNetworkAbortSignal: () => new AbortController().signal,
}));
vi.mock('@queries/auth/user-info', () => ({
  authKeys: { userInfo: { queryKey: ['auth', 'userInfo'] } },
  invalidateUserInfo: mocks.invalidateUserInfo,
}));
vi.mock('@queries/client', () => ({
  queryClient: { getQueryState: () => undefined },
}));
vi.mock('@solidjs/router', () => ({
  Navigate: () => null,
  useNavigate: () => mocks.navigate,
  useLocation: () => ({ search: '' }),
}));

import { fetchWithToken, unsetTokenPromise } from '@core/util/fetchWithToken';
import { SessionExpiry } from './SessionExpiredRedirect';

const API = 'https://localhost/anything';

/** A server whose refresh answers come from `refresh`, one per call. */
function serve(...refresh: (() => Promise<Response>)[]) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    if (!String(input).includes('/jwt/refresh')) {
      return new Response('{}', { status: 401 });
    }
    const next = refresh.length > 1 ? refresh.shift() : refresh[0];
    if (!next) throw new Error('no refresh answer');
    return next();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
const answer = (status: number, body = '{}') =>
  vi.fn(async () => new Response(body, { status }));
const offline = vi.fn(async () => {
  throw new TypeError('Failed to fetch');
});

function openPage(url: string) {
  const replace = vi.fn();
  vi.stubGlobal('location', Object.assign(new URL(url), { replace }));
  return replace;
}

/** The chrome of a signed-in app, whose user info is cached. */
function renderSignedIn() {
  const [authenticated, setAuthenticated] = createSignal<boolean | undefined>(
    true
  );
  const view = render(() => (
    <SessionExpiry
      isAuthenticated={authenticated()}
      signedOut={<p>visitor banner</p>}
    />
  ));
  return { view, setAuthenticated };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tauri = false;
  mocks.loginCookie = true;
  mocks.clear.mockResolvedValue(undefined);
  mocks.invalidateUserInfo.mockResolvedValue(undefined);
  unsetTokenPromise();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a session the server rejects while the app is open', () => {
  it.each([
    ['401', () => answer(401)],
    ['400 with its reason', () => answer(400, 'invalid refresh token')],
  ])('goes to sign in and keeps the page (%s)', async (_name, rejected) => {
    const replace = openPage('https://quewd.example/app/tasks?view=1');
    serve(rejected());
    renderSignedIn();

    await fetchWithToken(API);

    await vi.waitFor(() =>
      expect(replace).toHaveBeenCalledExactlyOnceWith(
        `/app/welcome?next=${encodeURIComponent('/tasks?view=1')}`
      )
    );
    expect(mocks.clear).toHaveBeenCalledWith('session-expired');
  });

  it('keeps the page a desktop app holds in the hash', async () => {
    mocks.tauri = true;
    openPage('https://quewd.example/app/#/channel/abc?message=1');
    serve(answer(401));
    renderSignedIn();

    await fetchWithToken(API);

    await vi.waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith(
        `/welcome?next=${encodeURIComponent('/channel/abc?message=1')}`,
        { replace: true }
      )
    );
    expect(mocks.reloadApp).toHaveBeenCalledWith('logout');
  });

  it('keeps the page when sign-in was already opened for it', async () => {
    const next = `/welcome?next=${encodeURIComponent('/tasks')}`;
    const replace = openPage(`https://quewd.example/app${next}`);
    serve(answer(401));
    renderSignedIn();

    await fetchWithToken(API);

    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith(`/app${next}`));
  });
});

describe('a healthy session stays signed in', () => {
  it.each([
    ['a server error', () => answer(503)],
    ['a proxy error', () => answer(400, 'Bad Request')],
    ['no network', () => offline],
  ])('through %s on refresh', async (_name, refresh) => {
    const replace = openPage('https://quewd.example/app/tasks');
    serve(refresh());
    renderSignedIn();

    await fetchWithToken(API);
    await settle();

    expect(replace).not.toHaveBeenCalled();
    expect(mocks.clear).not.toHaveBeenCalled();
  });

  it('when another tab used the refresh token first', async () => {
    const replace = openPage('https://quewd.example/app/tasks');
    // This tab's refresh loses the race; the next one has the new cookie.
    const fetchMock = serve(answer(401), answer(200));
    renderSignedIn();

    await fetchWithToken(API);
    await vi.waitFor(() => expect(mocks.invalidateUserInfo).toHaveBeenCalled());
    await settle();

    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).includes('refresh'))
    ).toHaveLength(2);
    expect(replace).not.toHaveBeenCalled();
    expect(mocks.clear).not.toHaveBeenCalled();
  });

  it('when the check that follows a rejection gets no answer', async () => {
    const replace = openPage('https://quewd.example/app/tasks');
    serve(answer(401), offline);
    renderSignedIn();

    await fetchWithToken(API);
    await settle();

    expect(replace).not.toHaveBeenCalled();
    expect(mocks.clear).not.toHaveBeenCalled();
  });
});

it('leaves a visitor who never signed in on the page', async () => {
  mocks.loginCookie = false;
  const replace = openPage('https://quewd.example/app/shared/abc');
  serve(answer(401));
  const { view, setAuthenticated } = renderSignedIn();
  setAuthenticated(undefined);

  await fetchWithToken(API);
  await settle();
  expect(view.queryByText('visitor banner')).toBeNull();
  setAuthenticated(false);

  expect(view.queryByText('visitor banner')).not.toBeNull();
  expect(replace).not.toHaveBeenCalled();
  expect(mocks.navigate).not.toHaveBeenCalled();
});
