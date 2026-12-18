import type { AppEvents } from '@app/lib/analytics/app-events';
import { type Accessor, createContext, useContext } from 'solid-js';

export type AuthUser = {
  id: string;
  email: string | undefined;
  tutorialComplete: boolean;
  isAgent: boolean;
};

export type AuthSession =
  | { t: 'loading' }
  | { t: 'signed-out' }
  | { t: 'signed-in'; user: AuthUser };

export type SsoProvider = 'google' | 'microsoft' | 'apple';
export type AuthIntent = 'login' | 'signup' | 'agent-signup';

export type SendCodeResult =
  /** `autoCode`: local backends return the code so dev logins are one click. */
  | { t: 'code-sent'; autoCode?: string }
  /** The address belongs to an SSO domain; the page is navigating there. */
  | { t: 'redirected' }
  | { t: 'failed'; message: string };

export type PasswordSignInResult =
  | { t: 'signed-in' }
  /** Wrong password, or no such account: the server does not say which. */
  | { t: 'incorrect' }
  /** Too many wrong tries for this address or network. */
  | { t: 'rate-limited' }
  | { t: 'failed'; message: string };

export type VerifyCodeResult =
  | { t: 'verified' }
  | { t: 'invalid-code' }
  /** Too many attempts for this address; the code itself may be right. */
  | { t: 'rate-limited' }
  | { t: 'failed' };

type AuthEventName = 'login' | 'sign_up_click';
type TrackAuth = <E extends AuthEventName>(
  event: E,
  data?: E extends keyof AppEvents ? AppEvents[E] : Record<string, unknown>
) => void;

/** Everything sign-in and sign-up need from the app. */
export type AuthContext = {
  session: Accessor<AuthSession>;
  /** Leaves for the identity provider; on web the page navigates away. */
  startSso(provider: SsoProvider, intent: AuthIntent): Promise<void>;
  sendEmailCode(input: {
    email: string;
    isAgent: boolean;
    reason?: 'sign-in' | 'reset-password';
  }): Promise<SendCodeResult>;
  /**
   * Whether this address signs in with the emailed code alone (the store
   * review account). It goes straight to the code, with no password step and
   * no offer to add a password.
   */
  isCodeOnlyAddress(email: string): Promise<boolean>;
  signInWithPassword(input: {
    email: string;
    password: string;
  }): Promise<PasswordSignInResult>;
  verifyEmailCode(input: {
    email: string;
    code: string;
  }): Promise<VerifyCodeResult>;
  /** Exchanges the auth service's return-URL code for session cookies. */
  redeemSessionToken(token: string): Promise<boolean>;
  /**
   * Refreshes everything that depends on who is signed in. An emailed code
   * carries no Gmail grant, so that sign-in does not provision an inbox.
   */
  completeLogin(): Promise<void>;
  identify(user: { id: string; email: string | undefined }): void;
  pageView(name: AuthIntent): void;
  track: TrackAuth;
  notifyFailure(message: string): void;
};

const Context = createContext<AuthContext>();

export const AuthProvider = Context.Provider;

export function useAuthContext(): AuthContext {
  const context = useContext(Context);
  if (!context) throw new Error('AuthProvider is required');
  return context;
}
