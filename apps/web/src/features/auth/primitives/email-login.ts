import { INVALID_EMAIL_MESSAGE, isValidEmailAddress } from '@core/util/email';
import { fireAndForget } from '@core/util/fireAndForget';
import { createSignal, onCleanup } from 'solid-js';
import type {
  AuthContext,
  AuthIntent,
  VerifyCodeResult,
} from '../context/auth-context';
import { isCompleteCode, RESEND_AFTER_SECONDS } from '../core/email-code';

export type LoginStep = 'choose' | 'email' | 'password' | 'verify';

export const PASSWORD_INCORRECT_MESSAGE =
  'Incorrect email or password. Check them and try again, or email yourself a code.';
export const PASSWORD_LOCKED_MESSAGE =
  'Too many tries. Wait 15 minutes, or email yourself a code to sign in now.';
export const PASSWORD_MISSING_MESSAGE = 'Enter your password.';

const VERIFY_ERRORS = {
  'invalid-code': 'Invalid code.',
  'rate-limited': 'Too many attempts. Wait a minute, then try again.',
  failed: 'Couldn’t perform verification.',
} satisfies Record<Exclude<VerifyCodeResult['t'], 'verified'>, string>;

type EmailLoginCapabilities = Pick<
  AuthContext,
  | 'session'
  | 'sendEmailCode'
  | 'signInWithPassword'
  | 'isCodeOnlyAddress'
  | 'verifyEmailCode'
  | 'completeLogin'
  | 'identify'
  | 'track'
>;

/**
 * Sign-in: email, then the account's password; an emailed one-time code is the
 * fallback and also how a forgotten password is reset. Signing up goes
 * straight to the code, which also proves the address.
 */
export function createEmailLogin(
  context: EmailLoginCapabilities,
  options: {
    intent: AuthIntent;
    initialEmail?: string;
    /** Send the code for `initialEmail` right away (dev persona links). */
    autoStart?: boolean;
    /**
     * A code is about to be checked, or a password just signed in. The session
     * can change as soon as the server answers, so what it needs is set first.
     */
    beforeSignIn?: () => void;
    /** After a verified sign-in. */
    onVerified?: () => void;
    /** A provider sign-in just failed: open on the email step and say why. */
    fallbackNotice?: string;
  }
) {
  const [step, setStep] = createSignal<LoginStep>(
    options.initialEmail || options.fallbackNotice ? 'email' : 'choose'
  );
  const [email, setEmail] = createSignal(options.initialEmail ?? '');
  const [password, setPassword] = createSignal('');
  const [signingIn, setSigningIn] = createSignal(false);
  const [passwordError, setPasswordError] = createSignal<string>();
  // Which way the code step was reached, so Back returns to where they were.
  let cameFromPassword = false;
  let codeReason: 'sign-in' | 'reset-password' = 'sign-in';
  const [sending, setSending] = createSignal(false);
  const [sendError, setSendError] = createSignal<string | undefined>(
    options.fallbackNotice
  );
  const [code, setCode] = createSignal('');
  const [verifying, setVerifying] = createSignal(false);
  const [verifyError, setVerifyError] = createSignal<string>();
  const [resendIn, setResendIn] = createSignal(0);

  let attempt = 0;
  let verifiedAttempt: number | undefined;
  const resetAttempt = () => {
    attempt += 1;
    verifiedAttempt = undefined;
  };

  let countdown: ReturnType<typeof setInterval> | undefined;
  const startResendCountdown = () => {
    clearInterval(countdown);
    setResendIn(RESEND_AFTER_SECONDS);
    countdown = setInterval(() => {
      setResendIn((seconds) => Math.max(0, seconds - 1));
      if (resendIn() === 0) clearInterval(countdown);
    }, 1000);
  };
  onCleanup(() => clearInterval(countdown));

  const finish = async () => {
    options.beforeSignIn?.();
    await context.completeLogin();
    const session = context.session();
    if (session.t === 'signed-in') {
      context.track('login', { method: 'email' });
      context.identify(session.user);
    }
    options.onVerified?.();
  };

  const verify = async (value = code()) => {
    const address = email();
    if (verifying() || !isCompleteCode(value) || !address) return;
    setVerifying(true);
    setVerifyError();
    const currentAttempt = attempt;
    if (verifiedAttempt !== currentAttempt) {
      options.beforeSignIn?.();
      const result = await context.verifyEmailCode({
        email: address,
        code: value,
      });
      if (attempt !== currentAttempt) {
        setVerifying(false);
        return;
      }
      if (result.t !== 'verified') {
        setVerifying(false);
        // A rejected code must not spend another attempt on Verify.
        if (result.t === 'invalid-code') setCode('');
        setVerifyError(VERIFY_ERRORS[result.t]);
        return;
      }
      // The one-time code is consumed even if local session cleanup fails.
      // Only this attempt may retry completion without verifying it again.
      verifiedAttempt = currentAttempt;
    }
    try {
      await finish();
    } catch (error) {
      setVerifying(false);
      throw error;
    }
  };

  /** Send (or resend) the code; reports whether a code went out. */
  const send = async (): Promise<boolean> => {
    const address = email().trim();
    if (sending()) return false;
    // The form is `novalidate`, so a bad address is caught here and shown
    // inline in Quewd's style instead of the browser's validation bubble.
    if (!isValidEmailAddress(address)) {
      setSendError(INVALID_EMAIL_MESSAGE);
      return false;
    }
    resetAttempt();
    setSending(true);
    setSendError();
    try {
      const result = await context.sendEmailCode({
        email: address,
        isAgent: options.intent === 'agent-signup',
        reason: codeReason,
      });
      switch (result.t) {
        case 'code-sent':
          setEmail(address);
          setCode('');
          setStep('verify');
          startResendCountdown();
          if (result.autoCode) {
            setCode(result.autoCode);
            fireAndForget(verify(result.autoCode), 'email-login');
          }
          return true;
        case 'redirected':
          return false;
        case 'failed':
          setSendError(result.message);
          return false;
      }
    } finally {
      setSending(false);
    }
  };

  /**
   * Where a login address goes next: the password step, or for the store
   * review account (no password) straight to the emailed code.
   */
  const continueToSignInStep = async (address: string) => {
    setSending(true);
    const codeOnly = await context
      .isCodeOnlyAddress(address)
      .catch(() => false);
    setSending(false);
    // The address was edited or Back was pressed while asking.
    if (email() !== address || step() !== 'email') return;
    if (codeOnly) {
      await send();
      return;
    }
    setStep('password');
  };

  /** Signs in with the password typed on the password step. */
  const signInWithPassword = async () => {
    const address = email().trim();
    if (signingIn()) return;
    if (!password()) {
      setPasswordError(PASSWORD_MISSING_MESSAGE);
      return;
    }
    setSigningIn(true);
    setPasswordError();
    try {
      options.beforeSignIn?.();
      const result = await context.signInWithPassword({
        email: address,
        password: password(),
      });
      switch (result.t) {
        case 'signed-in':
          setPassword('');
          await finish();
          return;
        case 'incorrect':
          setPassword('');
          setPasswordError(PASSWORD_INCORRECT_MESSAGE);
          return;
        case 'rate-limited':
          setPassword('');
          setPasswordError(PASSWORD_LOCKED_MESSAGE);
          return;
        case 'failed':
          setPasswordError(result.message);
          return;
      }
    } finally {
      setSigningIn(false);
    }
  };

  /** Sends a code from the password step, as the fallback or to reset. */
  const sendCodeFromPassword = async (reason: 'sign-in' | 'reset-password') => {
    codeReason = reason;
    cameFromPassword = true;
    setPasswordError();
    const sent = await send();
    if (!sent) setPasswordError(sendError());
  };

  if (options.autoStart && options.initialEmail)
    fireAndForget(send(), 'email-login');

  return {
    step,
    email,
    setEmail: (address: string) => {
      if (address !== email()) resetAttempt();
      return setEmail(address);
    },
    password,
    setPassword,
    signingIn,
    passwordError,
    sending,
    sendError,
    code,
    setCode,
    verifying,
    verifyError,
    resendIn,
    canVerify: () => isCompleteCode(code()) && !verifying(),
    chooseEmail: () => {
      resetAttempt();
      if (options.intent !== 'login')
        context.track('sign_up_click', { method: 'email' });
      setStep('email');
    },
    submitEmail: () => {
      // Signing in asks for the password; signing up proves the address by code.
      if (options.intent !== 'login') {
        codeReason = 'sign-in';
        cameFromPassword = false;
        return fireAndForget(send(), 'email-login');
      }
      const address = email().trim();
      if (!isValidEmailAddress(address)) {
        setSendError(INVALID_EMAIL_MESSAGE);
        return;
      }
      resetAttempt();
      codeReason = 'sign-in';
      cameFromPassword = false;
      setEmail(address);
      setSendError();
      setPassword('');
      setPasswordError();
      fireAndForget(continueToSignInStep(address), 'email-login');
    },
    signInWithPassword: () =>
      fireAndForget(signInWithPassword(), 'email-login'),
    emailCodeInstead: () =>
      fireAndForget(sendCodeFromPassword('sign-in'), 'email-login'),
    forgotPassword: () =>
      fireAndForget(sendCodeFromPassword('reset-password'), 'email-login'),
    verify: (value?: string) => fireAndForget(verify(value), 'email-login'),
    resend: async () => {
      setVerifyError();
      // A failed resend may be retried at once; a sent one restarts the wait.
      if (!(await send())) setResendIn(0);
    },
    back: () => {
      resetAttempt();
      if (step() === 'verify') {
        setCode('');
        setVerifyError();
        setStep(cameFromPassword ? 'password' : 'email');
      } else if (step() === 'password') {
        setPassword('');
        setPasswordError();
        setStep('email');
      } else {
        setSendError();
        setStep('choose');
      }
    },
  };
}

export type EmailLogin = ReturnType<typeof createEmailLogin>;
