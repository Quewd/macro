import { GENERIC_ERROR_MESSAGE } from '@core/util/friendlyError';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();

vi.mock('@core/util/platformFetch', () => ({
  platformFetch: (...args: unknown[]) => fetchMock(...args),
}));
vi.mock('@service-auth/client', () => ({ authServiceClient: {} }));
vi.mock('@app/lib/analytics/metaClickIds', () => ({
  appendMetaClickIds: () => {},
  metaClickHeaders: () => ({}),
}));
vi.mock('@core/constant/servers', () => ({
  SERVER_HOSTS: { 'auth-service': 'https://auth.test' },
}));

const { EMAIL_BLOCKED_MESSAGE, EMAIL_RATE_LIMITED_MESSAGE, sendEmailCode } =
  await import('./auth-requests');

const send = () =>
  sendEmailCode({ email: 'qa-test@example.com', isAgent: false });

describe('sendEmailCode', () => {
  beforeEach(() => fetchMock.mockReset());

  it('words a 403 instead of showing its body', async () => {
    fetchMock.mockResolvedValue(new Response('closed', { status: 403 }));
    const result = await send();
    expect(result).toEqual({ t: 'failed', message: EMAIL_BLOCKED_MESSAGE });
    expect(JSON.stringify(result)).not.toContain('closed');
  });

  it('words rate limiting', async () => {
    fetchMock.mockResolvedValue(new Response('slow down', { status: 429 }));
    expect(await send()).toEqual({
      t: 'failed',
      message: EMAIL_RATE_LIMITED_MESSAGE,
    });
  });

  it('hides server errors behind the generic message', async () => {
    fetchMock.mockResolvedValue(
      new Response('panicked at src/main.rs', { status: 500 })
    );
    expect(await send()).toEqual({
      t: 'failed',
      message: GENERIC_ERROR_MESSAGE,
    });
  });

  it('keeps a readable 4xx sentence', async () => {
    fetchMock.mockResolvedValue(
      new Response('That email address is not allowed.', { status: 400 })
    );
    expect(await send()).toEqual({
      t: 'failed',
      message: 'That email address is not allowed.',
    });
  });
});

describe('signInWithPassword', () => {
  const passwordLogin = vi.fn();
  beforeEach(() => passwordLogin.mockReset());

  async function signIn() {
    const { authServiceClient } = await import('@service-auth/client');
    Object.assign(authServiceClient, { passwordLogin });
    const { signInWithPassword } = await import('./auth-requests');
    return signInWithPassword({
      email: ' member@example.com ',
      password: 'a-long-password',
    });
  }

  it('signs in and trims the address', async () => {
    const { ok } = await import('neverthrow');
    passwordLogin.mockResolvedValue(
      ok({ access_token: 'a', refresh_token: 'r' })
    );
    expect(await signIn()).toEqual({ t: 'signed-in' });
    expect(passwordLogin).toHaveBeenCalledWith({
      email: 'member@example.com',
      password: 'a-long-password',
    });
  });

  it.each([
    ['UNAUTHORIZED', { t: 'incorrect' }],
    ['RATE_LIMITED', { t: 'rate-limited' }],
  ])('sorts %s', async (code, expected) => {
    const { err } = await import('neverthrow');
    passwordLogin.mockResolvedValue(err([{ code, message: 'x' }]));
    expect(await signIn()).toEqual(expected);
  });

  it('hides a server error behind the generic message', async () => {
    const { err } = await import('neverthrow');
    passwordLogin.mockResolvedValue(
      err([{ code: 'SERVER_ERROR', message: 'boom' }])
    );
    expect(await signIn()).toEqual({
      t: 'failed',
      message: GENERIC_ERROR_MESSAGE,
    });
  });

  it('reports a network failure as a failure to retry', async () => {
    const { err } = await import('neverthrow');
    passwordLogin.mockResolvedValue(
      err([{ code: 'NETWORK_ERROR', message: 'offline' }])
    );
    expect((await signIn()).t).toBe('failed');
  });
});

describe('the password prompt after a code sign-in', () => {
  beforeEach(() => sessionStorage.clear());

  it('is remembered when a code verifies, and a forgot-password send remembers a reset', async () => {
    const { authServiceClient } = await import('@service-auth/client');
    const { ok } = await import('neverthrow');
    Object.assign(authServiceClient, {
      passwordlessCallback: vi.fn().mockResolvedValue(ok({})),
    });
    fetchMock.mockResolvedValue(Response.json({}));
    const { verifyEmailCode, sendEmailCode } = await import('./auth-requests');
    const { takePasswordPrompt } = await import('../core/password-prompt');

    await verifyEmailCode({ email: 'a@example.com', code: '424242' });
    expect(takePasswordPrompt()).toBe('offer');

    await sendEmailCode({
      email: 'a@example.com',
      isAgent: false,
      reason: 'reset-password',
    });
    await verifyEmailCode({ email: 'a@example.com', code: '424242' });
    expect(takePasswordPrompt()).toBe('reset');
  });
});
