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
