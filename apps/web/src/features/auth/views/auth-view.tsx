import { fireAndForget } from '@core/util/fireAndForget';
import { Stepper } from '@ui/components/Stepper';
import {
  type Accessor,
  type JSX,
  Match,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import { EmailForm } from '../components/email-form';
import { LoginCard } from '../components/login-card';
import { LoginPicker } from '../components/login-picker';
import { PasswordForm } from '../components/password-form';
import { VerifyForm } from '../components/verify-form';
import {
  type AuthIntent,
  type AuthUser,
  useAuthContext,
} from '../context/auth-context';
import { createEmailLogin, type EmailLogin } from '../primitives/email-login';
import {
  createSessionIdentity,
  redeemSessionToken,
} from '../primitives/session';

/** What desktop sign-up hands onboarding's opening slides. */
export type SignupJourneySlots = {
  /** Absent while Google is not set up: sign-up offers email only. */
  onGoogle?: () => Promise<void>;
  /** Absent while Microsoft sign-up is off. */
  onMicrosoft?: () => Promise<void>;
  onBackFromEmail: () => void;
  onSignIn: () => void;
  onAgentSignup: () => void;
  emailForm: JSX.Element;
  showingEmail: boolean;
};

/** Sign-in and sign-up: SSO or an emailed code, then whatever comes next. */
export function AuthView(props: {
  intent: AuthIntent;
  showApple: boolean;
  /** Continue with Google, shown unless false (Google is not set up). */
  showGoogle?: boolean;
  /** Continue with Microsoft, behind `enable-microsoft-signup`. */
  showMicrosoft?: boolean;
  /** The header yields to the on-screen keyboard on phones. */
  compact: boolean;
  initialEmail?: string;
  autoStart?: boolean;
  /** Why a provider sign-in just failed; the email step opens instead. */
  ssoFallbackNotice?: string;
  /** The session code an SSO return put on the URL. */
  token?: string;
  /** An email sign-in is about to complete; the page still shows this view. */
  beforeSignIn?: () => void;
  onVerified?: () => void;
  /** Desktop sign-up: onboarding's slides host Google and the email form. */
  signupJourney?: (slots: SignupJourneySlots) => JSX.Element;
  /** Switches a returning visitor from sign-up to sign-in. */
  onSignIn?: () => void;
  /** Switches an agent from sign-up to the agent signup page. */
  onAgentSignup?: () => void;
  /** Switches a new visitor from sign-in to sign-up. */
  onSignUp?: () => void;
  /**
   * Shown while the session is still resolving on a cold load, instead of the
   * signed-out screens a returning visitor would otherwise see flash by.
   */
  pending?: () => JSX.Element;
  /** What a signed-in visitor sees instead. */
  signedIn: (user: Accessor<AuthUser>) => JSX.Element;
}) {
  const context = useAuthContext();
  const login = createEmailLogin(context, {
    intent: props.intent,
    initialEmail: props.initialEmail,
    autoStart: props.autoStart,
    beforeSignIn: () => props.beforeSignIn?.(),
    onVerified: props.onVerified,
    fallbackNotice: props.ssoFallbackNotice,
  });
  createSessionIdentity(context);
  redeemSessionToken(context, () => props.token);
  onMount(() => context.pageView(props.intent));

  const user = () => {
    const session = context.session();
    return session.t === 'signed-in' ? session.user : undefined;
  };

  // The slides offer Microsoft only beside Google.
  const offersProvider = () =>
    props.showGoogle !== false ||
    (!props.signupJourney && (props.showMicrosoft === true || props.showApple));

  const signedOut = () => (
    <Switch>
      <Match when={props.signupJourney}>
        {(journey) =>
          journey()({
            onGoogle:
              props.showGoogle !== false
                ? () => context.startSso('google', 'signup')
                : undefined,
            onMicrosoft: props.showMicrosoft
              ? () => context.startSso('microsoft', 'signup')
              : undefined,
            onBackFromEmail: login.back,
            onSignIn: () => props.onSignIn?.(),
            onAgentSignup: () => props.onAgentSignup?.(),
            showingEmail: login.step() !== 'choose',
            emailForm: (
              <Show
                when={login.step() !== 'choose' || props.showGoogle === false}
              >
                <Stepper
                  step={journeyStepIndex(login.step())}
                  transition={Stepper.transitions.scale}
                >
                  <Stepper.Step>
                    <EmailStep
                      login={login}
                      intent={props.intent}
                      canGoBack={offersProvider()}
                    />
                  </Stepper.Step>
                  <Stepper.Step>
                    <PasswordStep login={login} />
                  </Stepper.Step>
                  <Stepper.Step>
                    <VerifyStep login={login} />
                  </Stepper.Step>
                </Stepper>
              </Show>
            ),
          })
        }
      </Match>
      <Match when={true}>
        <LoginCard
          compact={props.compact}
          agentSignup={props.intent === 'agent-signup'}
          // Offered while choosing how to sign in, not once a code or password
          // for an existing account is being entered.
          onSignUp={
            props.intent === 'login' &&
            (login.step() === 'choose' || login.step() === 'email')
              ? props.onSignUp
              : undefined
          }
        >
          <Stepper
            step={STEP_INDEX[login.step()]}
            transition={Stepper.transitions.scale}
          >
            <Stepper.Step>
              <LoginPicker
                showApple={props.showApple}
                showGoogle={props.showGoogle !== false}
                showMicrosoft={props.showMicrosoft === true}
                onGoogle={() =>
                  fireAndForget(
                    context.startSso('google', props.intent),
                    'auth'
                  )
                }
                onMicrosoft={() =>
                  fireAndForget(
                    context.startSso('microsoft', props.intent),
                    'auth'
                  )
                }
                onApple={() =>
                  fireAndForget(context.startSso('apple', props.intent), 'auth')
                }
                onEmail={login.chooseEmail}
              />
            </Stepper.Step>
            <Stepper.Step>
              <EmailStep
                login={login}
                intent={props.intent}
                canGoBack={offersProvider()}
              />
            </Stepper.Step>
            <Stepper.Step>
              <PasswordStep login={login} />
            </Stepper.Step>
            <Stepper.Step>
              <VerifyStep login={login} />
            </Stepper.Step>
          </Stepper>
        </LoginCard>
      </Match>
    </Switch>
  );

  return (
    <Show when={context.session().t !== 'loading'} fallback={props.pending?.()}>
      <Show when={user()} fallback={signedOut()}>
        {(signedIn) => (
          // Refreshes update the existing workspace; only changing accounts
          // should remount it and restart its pending work.
          <Show when={signedIn().id} keyed>
            {(_id) => props.signedIn(signedIn)}
          </Show>
        )}
      </Show>
    </Show>
  );
}

const STEP_INDEX = { choose: 0, email: 1, password: 2, verify: 3 } as const;

/** The sign-up slides hold the picker elsewhere, so their steps start at email. */
function journeyStepIndex(step: keyof typeof STEP_INDEX) {
  return step === 'verify' ? 2 : step === 'password' ? 1 : 0;
}

function EmailStep(props: {
  login: EmailLogin;
  intent: AuthIntent;
  canGoBack: boolean;
}) {
  return (
    <EmailForm
      email={props.login.email()}
      nextIsPassword={props.intent === 'login'}
      sending={props.login.sending()}
      error={props.login.sendError()}
      onEmailInput={props.login.setEmail}
      onSubmit={props.login.submitEmail}
      onBack={props.canGoBack ? props.login.back : undefined}
    />
  );
}

function PasswordStep(props: { login: EmailLogin }) {
  return (
    <PasswordForm
      email={props.login.email()}
      password={props.login.password()}
      signingIn={props.login.signingIn()}
      sendingCode={props.login.sending()}
      error={props.login.passwordError()}
      onPasswordInput={props.login.setPassword}
      onSubmit={props.login.signInWithPassword}
      onEmailCode={props.login.emailCodeInstead}
      onForgotPassword={props.login.forgotPassword}
      onBack={props.login.back}
    />
  );
}

function VerifyStep(props: { login: EmailLogin }) {
  return (
    <VerifyForm
      email={props.login.email()}
      code={props.login.code()}
      verifying={props.login.verifying()}
      canVerify={props.login.canVerify()}
      resendIn={props.login.resendIn()}
      resending={props.login.sending()}
      error={props.login.verifyError() ?? props.login.sendError()}
      onCodeInput={props.login.setCode}
      onVerify={props.login.verify}
      onResend={() => fireAndForget(props.login.resend(), 'auth')}
      onBack={props.login.back}
    />
  );
}
