/** @vitest-environment jsdom */
import { okAsync } from 'neverthrow';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  startSso: vi.fn(),
  initEmailLink: vi.fn(),
  exchangeSessionCode: vi.fn(async () => true),
}));

vi.mock('@app/lib/analytics/analytics-context', () => ({
  useAnalytics: () => ({}),
}));
vi.mock('@core/email-link', () => ({
  useEmailLinks: () => ({ initEmailLink: mocks.initEmailLink }),
}));
vi.mock('@core/component/Toast/Toast', () => ({ toast: {} }));
vi.mock('@core/context/user', () => ({ deriveIsAuthenticated: () => false }));
vi.mock('@core/util/fetchWithToken', () => ({ unsetTokenPromise: vi.fn() }));
vi.mock('@queries/auth/user-info', () => ({
  invalidateAllAfterLogin: vi.fn(async () => {}),
  useUserInfoQuery: () => ({}),
}));
vi.mock('@queries/gate', () => ({ queryReadyGate: () => false }));
vi.mock('./queries/auth-requests', () => ({
  exchangeSessionCode: mocks.exchangeSessionCode,
  sendEmailCode: vi.fn(),
  signInWithPassword: vi.fn(),
  isCodeOnlyAddress: vi.fn(),
  verifyEmailCode: vi.fn(),
}));
vi.mock('./useSsoLogin', () => ({ useSsoLogin: () => mocks.startSso }));

import { createAppAuthContext } from './create-app-auth-context';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.initEmailLink.mockReturnValue(okAsync('link'));
});

it.each(['login', 'signup', 'agent-signup'] as const)(
  'asks Google for identity only on %s',
  (intent) => {
    createAppAuthContext().startSso('google', intent);
    expect(mocks.startSso).toHaveBeenCalledWith('google');
  }
);

// Signing in carries no mail grant. Setting up an inbox here would bring back
// one the person had disconnected.
it('connects no inbox when a sign-in completes', async () => {
  await createAppAuthContext().redeemSessionToken('code');
  expect(mocks.exchangeSessionCode).toHaveBeenCalledWith('code');
  expect(mocks.initEmailLink).not.toHaveBeenCalled();
});
