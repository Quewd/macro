import {
  appendMetaClickIds,
  metaClickHeaders,
} from '@app/lib/analytics/metaClickIds';
import { SERVER_HOSTS } from '@core/constant/servers';
import {
  friendlyError,
  GENERIC_ERROR_MESSAGE,
  OFFLINE_ERROR_MESSAGE,
} from '@core/util/friendlyError';
import { platformFetch } from '@core/util/platformFetch';
import { authServiceClient } from '@service-auth/client';
import type {
  PasswordSignInResult,
  SendCodeResult,
  VerifyCodeResult,
} from '../context/auth-context';
import {
  forgetPasswordPrompt,
  rememberPasswordPrompt,
} from '../core/password-prompt';

/** Where the passwordless magic link returns. */
const REDIRECT_URI = `${window.location.origin}/app`;

export const EMAIL_BLOCKED_MESSAGE =
  'This email can’t sign in right now. Try Google or Microsoft, or contact support.';
export const EMAIL_RATE_LIMITED_MESSAGE =
  'Too many tries. Wait a minute and try again.';

/**
 * Words a failed passwordless request for the sign-in form. The server's body
 * is transport text (a 403 answers just `closed`), so known statuses get
 * fixed copy and anything else only passes if it reads like a sentence.
 */
export function sendCodeFailureMessage(status: number, body: string): string {
  if (status === 403) return EMAIL_BLOCKED_MESSAGE;
  if (status === 429) return EMAIL_RATE_LIMITED_MESSAGE;
  if (status >= 500) return GENERIC_ERROR_MESSAGE;
  return friendlyError(body);
}

const referralCode = () =>
  new URL(window.location.href).searchParams.get('referral_code');

/** Signs in with the email's password. The server answers a wrong password and an unknown email the same way. */
export async function signInWithPassword(input: {
  email: string;
  password: string;
}): Promise<PasswordSignInResult> {
  const tokens = await authServiceClient
    .passwordLogin({ email: input.email.trim(), password: input.password })
    .catch(() => undefined);
  if (!tokens) return { t: 'failed', message: OFFLINE_ERROR_MESSAGE };
  if (tokens.isOk()) {
    // A password is as good as a code: nothing to offer, nothing to reset.
    forgetPasswordPrompt();
    return { t: 'signed-in' };
  }
  const code = tokens.error[0]?.code;
  if (code === 'UNAUTHORIZED') return { t: 'incorrect' };
  if (code === 'RATE_LIMITED') return { t: 'rate-limited' };
  return { t: 'failed', message: GENERIC_ERROR_MESSAGE };
}

/** Starts passwordless sign-in: the fallback to a password, and how a forgotten one is reset. */
export async function sendEmailCode(input: {
  email: string;
  isAgent: boolean;
  /** `reset-password`: after the code verifies, ask for a new password. */
  reason?: 'sign-in' | 'reset-password';
}): Promise<SendCodeResult> {
  const { email, isAgent } = input;
  const referral_code = referralCode();
  const response = await platformFetch(
    `${SERVER_HOSTS['auth-service']}/login/passwordless`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...metaClickHeaders(),
      },
      body: JSON.stringify({
        redirect_uri: REDIRECT_URI,
        email,
        ...(referral_code && { referral_code }),
        ...(isAgent && { is_agent: true }),
      }),
    }
  ).catch(() => undefined);
  if (!response) return { t: 'failed', message: OFFLINE_ERROR_MESSAGE };
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    return {
      t: 'failed',
      message: sendCodeFailureMessage(response.status, body),
    };
  }

  // 202: the address must sign in through its organization's identity provider.
  if (response.status === 202) {
    const body: unknown = await response.json().catch(() => undefined);
    if (
      !body ||
      typeof body !== 'object' ||
      !('idp_id' in body) ||
      typeof body.idp_id !== 'string' ||
      !body.idp_id
    )
      return {
        t: 'failed',
        message: 'Couldn’t start SSO login for this email.',
      };
    const sso = new URL(`${SERVER_HOSTS['auth-service']}/login/sso`);
    sso.searchParams.set('idp_id', body.idp_id);
    sso.searchParams.set('login_hint', email);
    if (referral_code) sso.searchParams.set('referral_code', referral_code);
    appendMetaClickIds(sso);
    window.location.href = sso.toString();
    return { t: 'redirected' };
  }

  // Local backends return the code so seeded persona logins skip the inbox.
  if (import.meta.env.DEV) {
    const body = (await response.json().catch(() => undefined)) as
      | { code?: string }
      | undefined;
    if (body?.code) {
      if (input.reason === 'reset-password') rememberPasswordPrompt('reset');
      return { t: 'code-sent', autoCode: body.code };
    }
  }
  // Only once the code is on its way: a failed send leaves nothing behind.
  if (input.reason === 'reset-password') rememberPasswordPrompt('reset');
  return { t: 'code-sent' };
}

/** Addresses the server said sign in by code alone, for this page's life. */
const codeOnlyAddresses = new Set<string>();

/** Asks the server whether this address skips the password step. A failed ask means "no": the person sees the normal password step. */
export async function isCodeOnlyAddress(email: string): Promise<boolean> {
  const address = email.trim().toLowerCase();
  const method = await authServiceClient
    .signInMethod(address)
    .catch(() => undefined);
  const codeOnly = method?.isOk() === true && method.value.code_only;
  if (codeOnly) codeOnlyAddresses.add(address);
  return codeOnly;
}

export async function verifyEmailCode(input: {
  email: string;
  code: string;
}): Promise<VerifyCodeResult> {
  const result = await authServiceClient.passwordlessCallback(input);
  if (result.isOk()) {
    // Signed in by code: offer a password to anyone without one. The review
    // account has none and never will.
    if (!codeOnlyAddresses.has(input.email.trim().toLowerCase()))
      rememberPasswordPrompt('offer');
    return { t: 'verified' };
  }
  const code = result.error[0]?.code;
  if (code === 'UNAUTHORIZED') return { t: 'invalid-code' };
  if (code === 'RATE_LIMITED') return { t: 'rate-limited' };
  return { t: 'failed' };
}

/** Exchanges the session code an SSO return carries for session cookies. */
export async function exchangeSessionCode(token: string): Promise<boolean> {
  const result = await authServiceClient.sessionLogin({ session_code: token });
  if (result.isErr())
    console.error('Failed to redeem session code', result.error);
  return result.isOk();
}
