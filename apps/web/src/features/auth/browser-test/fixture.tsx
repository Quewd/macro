import { ToastRegion } from '@core/component/Toast/ToastRegion';
import { UserContextProvider } from '@core/context/user';
import { authKeys } from '@queries/auth/keys';
import { queryClient } from '@queries/client';
import { QueryClientProvider } from '@tanstack/solid-query';
import { ImperativeDialogHost } from '@ui';
import { Layer } from '@ui/components/Layer';
import { PasswordCard } from '../../settings/components/password-card';
import { SettingsCard } from '../../settings/primitives';
import { macroLightTheme } from '../../theme/themes/quewd-light';
import { themeCssVars } from '../../theme/utils/themeCssVars';
import { rememberPasswordPrompt } from '../core/password-prompt';
import { ssoFallbackNotice } from '../core/sso-fallback';
import { PasswordPrompt } from '../PasswordPrompt';
import '@fontsource-variable/inter';
import '../../../index.css';
import { createSignal, For, Match, onMount, Show, Switch } from 'solid-js';
import { unwrap } from 'solid-js/store';
import { render } from 'solid-js/web';
import { OnboardingProvider } from '../../onboarding/context/onboarding-context';
import { resumeSignupOnSignIn } from '../../onboarding/primitives/flow-storage';
import { createFakeOnboarding } from '../../onboarding/tests/fake-onboarding-context';
import { renderInviteOfferStub } from '../../onboarding/tests/invite-offer-stub';
import { OnboardingFlowView } from '../../onboarding/views/onboarding-flow-view';
import { OnboardingPendingView } from '../../onboarding/views/onboarding-pending-view';
import { SignupJourneyView } from '../../onboarding/views/signup-journey-view';
import { SetPasswordDialog } from '../components/set-password-dialog';
import { AuthProvider, type AuthUser } from '../context/auth-context';
import { sessionTokenParam } from '../core/email-code';
import {
  createFakeAuth,
  defaultFakeAuthWorld,
  type FakeAuthWorld,
} from '../tests/fake-auth-context';
import { AuthView } from '../views/auth-view';
import { FIXTURE_KEYS } from './fixture-keys';

/**
 * The real sign-in, sign-up, and onboarding views over fake backends persisted
 * in sessionStorage. SSO is a real round-trip: the page reloads with the
 * `?token=` the auth service would append, and the view redeems it.
 */
const params = Object.fromEntries(new URLSearchParams(location.search));
const page = params.page ?? 'login';
/** `?latency=ms`: both backends load like a cold page instead of instantly. */
const latencyMs = Number(params.latency ?? 0);
/** `?verifyLatency=ms`: code checks take a network round trip. */
const verifyLatencyMs = Number(params.verifyLatency ?? 0);
const read = <T,>(key: string): T | undefined => {
  const raw = sessionStorage.getItem(key);
  return raw ? (JSON.parse(raw) as T) : undefined;
};
const write = (key: string, value: unknown) =>
  sessionStorage.setItem(key, JSON.stringify(value));
const land = (target: string) => {
  write(FIXTURE_KEYS.landed, target);
  location.assign(`${location.pathname}?page=landed`);
};

const auth = createFakeAuth(
  read<FakeAuthWorld>(FIXTURE_KEYS.auth) ?? {
    ...defaultFakeAuthWorld(),
    ...read<Partial<FakeAuthWorld>>(FIXTURE_KEYS.seed),
  },
  {
    onChange: (world) => write(FIXTURE_KEYS.auth, world),
    ssoEmail: sessionStorage.getItem(FIXTURE_KEYS.ssoEmail) ?? undefined,
    // The identity provider returns to the same page with a session code;
    // `?sso=cookie` models hosted web instead, where cookies are already set.
    ssoRedirect: async (provider, _intent, email) => {
      if (params.sso === 'cookie') {
        auth.update((draft) => {
          draft.accounts[email] ??= { tutorialComplete: false };
          draft.user = {
            id: `macro|${email}`,
            email,
            tutorialComplete: draft.accounts[email].tutorialComplete,
            isAgent: false,
          };
        });
        location.assign(location.href);
      } else {
        const token = `${provider}-${Date.now()}`;
        auth.update((draft) => {
          draft.sessionTokens[token] = email;
        });
        location.assign(`${location.pathname}?page=${page}&token=${token}`);
      }
      await new Promise(() => {});
    },
    sessionLatencyMs: latencyMs,
    verifyLatencyMs,
  }
);
// A verified code can precede a failed local cache/session cleanup. Keep the
// mounted view signed out until completion succeeds, as the real identity gate does.
if (params.cleanupFailure === 'once') {
  const session = auth.context.session;
  const completeLogin = auth.context.completeLogin;
  const verifyEmailCode = auth.context.verifyEmailCode;
  const sendEmailCode = auth.context.sendEmailCode;
  const consumed = new Set<string>();
  auth.context.verifyEmailCode = async (input) => {
    if (consumed.has(input.email)) return { t: 'invalid-code' };
    const result = await verifyEmailCode(input);
    if (result.t === 'verified') consumed.add(input.email);
    return result;
  };
  auth.context.sendEmailCode = async (input) => {
    const result = await sendEmailCode(input);
    if (result.t === 'code-sent') consumed.delete(input.email);
    return result;
  };
  const [ready, setReady] = createSignal(false);
  let failed = false;
  auth.context.session = () => (ready() ? session() : { t: 'signed-out' });
  auth.context.completeLogin = async () => {
    if (!failed) {
      failed = true;
      auth.context.notifyFailure('Local cleanup failed. Try signing in again.');
      throw new Error('Injected login cleanup failure');
    }
    await completeLogin();
    setReady(true);
  };
}
write(FIXTURE_KEYS.auth, structuredClone(unwrap(auth.world)));

/** The onboarding backend, which sees the account auth just signed in. */
function createOnboardingFor(user: AuthUser) {
  const fake = createFakeOnboarding(
    read<Parameters<typeof createFakeOnboarding>[0]>(
      FIXTURE_KEYS.onboarding
    ) ?? {
      viewer: {
        id: user.id,
        email: user.email ?? '',
        tutorialComplete: user.tutorialComplete,
        licensed: false,
      },
      inboxesToConnect: user.email ? [user.email] : [],
    },
    {
      onChange: (world) => write(FIXTURE_KEYS.onboarding, world),
      roundTrip: async (apply) => {
        apply();
        location.reload();
        await new Promise(() => {});
      },
      latencyMs,
    }
  );
  write(FIXTURE_KEYS.onboarding, structuredClone(unwrap(fake.world)));
  return fake;
}

declare global {
  interface Window {
    authFixture: {
      auth: () => FakeAuthWorld;
      calls: () => string[];
    };
  }
}
window.authFixture = {
  auth: () => structuredClone(unwrap(auth.world)),
  calls: auth.calls,
};

/** Desktop first-run users continue into onboarding; everyone else enters the app. */
function SignedIn(props: { user: AuthUser }) {
  const onboarding = createOnboardingFor(props.user);
  return (
    <Show when={!props.user.tutorialComplete} fallback={<EnterApp />}>
      <OnboardingProvider value={onboarding.context}>
        <OnboardingFlowView
          next={undefined}
          checkoutReturn={undefined}
          onNavigate={land}
          onRedirect={(url) => {
            location.assign(url);
            return 'page-leaving';
          }}
          onSignedOut={() => land('/login')}
          renderInviteOffer={renderInviteOfferStub}
        />
      </OnboardingProvider>
    </Show>
  );
}

function EnterApp() {
  onMount(() => land('/'));
  return null;
}

/** The signed-out slides only read presentation state; nothing to persist. */
function SignupJourney(props: Parameters<typeof SignupJourneyView>[0]) {
  return (
    <OnboardingProvider value={createFakeOnboarding({ viewer: null }).context}>
      <SignupJourneyView {...props} />
    </OnboardingProvider>
  );
}

function Fixture() {
  return (
    <AuthProvider value={auth.context}>
      <Switch>
        <Match when={page === 'landed'}>
          <main data-testid="landed" class="p-8 text-ink">
            Entered Quewd at {read<string>(FIXTURE_KEYS.landed)}
          </main>
        </Match>
        <Match when={page === 'settings-password' || page === 'prompt'}>
          <InAppFixture />
        </Match>
        <Match when={page === 'set-password'}>
          <SetPasswordFixture />
        </Match>
        <Match when={true}>
          <AuthView
            intent={page === 'signup' ? 'signup' : 'login'}
            showApple={params.apple !== undefined}
            showGoogle={params.providers !== 'none'}
            // On, as in dev builds; `?microsoft=off` is the production default.
            showMicrosoft={
              params.microsoft !== 'off' && params.providers !== 'none'
            }
            compact={false}
            initialEmail={params.email}
            token={sessionTokenParam(params.token)}
            ssoFallbackNotice={ssoFallbackNotice(params.sso_error)}
            beforeSignIn={resumeSignupOnSignIn}
            signupJourney={
              page === 'signup'
                ? (slots) => <SignupJourney {...slots} />
                : undefined
            }
            onSignIn={() => location.assign(`${location.pathname}?page=login`)}
            pending={
              page === 'signup' ? () => <OnboardingPendingView /> : undefined
            }
            signedIn={(user) => <SignedIn user={user()} />}
          />
        </Match>
      </Switch>
      <div
        role="status"
        aria-label="Notifications"
        class="fixed top-4 left-1/2 z-[2000] -translate-x-1/2 text-sm text-ink"
      >
        <For each={auth.notifications()}>
          {(message) => <p class="rounded bg-input px-3 py-2">{message}</p>}
        </For>
      </div>
    </AuthProvider>
  );
}

/**
 * The set/change-password dialog on its own. The sign-in service is answered
 * here the way FusionAuth's policy would (8 characters or more), so the
 * refusal text shown is the server's.
 */
function SetPasswordFixture() {
  const needsCurrent = params.has_password === '1';
  const stale = params.stale === '1';
  let confirmed = false;
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = String(input);
    const future = `h.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.s`;
    if (url.endsWith('/jwt/refresh'))
      return Response.json({ access_token: future, refresh_token: 'refresh' });
    if (url.endsWith('/jwt/macro_api_token'))
      return Response.json({ macro_api_token: future });
    // `?stale=1`: the sign-in is too old to set a password without a code.
    if (url.endsWith('/login/passwordless')) return Response.json({});
    if (url.includes('/oauth/passwordless/')) {
      confirmed = true;
      return Response.json({ access_token: future, refresh_token: 'refresh' });
    }
    if (!String(input).endsWith('/user/password'))
      return realFetch(input, init);
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      password: string;
      current_password?: string;
    };
    if (stale && !confirmed)
      return Response.json(
        { message: 'sign in again, or give your current password' },
        { status: 403 }
      );
    if (needsCurrent && body.current_password !== 'old-password-1')
      return Response.json(
        { message: 'incorrect current password' },
        { status: 400 }
      );
    if (body.password.length < 8)
      return Response.json(
        { message: 'Password must be at least 8 characters.' },
        { status: 422 }
      );
    return Response.json({});
  };
  // Signed in the way a password sign-in stores its tokens.
  localStorage.setItem(
    'macroAccessToken',
    JSON.stringify({
      accessToken: 'h.e30.s',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
    })
  );
  const [open, setOpen] = createSignal(true);
  const [saved, setSaved] = createSignal(false);
  return (
    <main class="p-8 text-ink">
      <p data-testid="saved">{saved() ? 'saved' : 'not saved'}</p>
      <SetPasswordDialog
        open={open()}
        onOpenChange={setOpen}
        title={needsCurrent ? 'Change password' : 'Add a password'}
        description={
          needsCurrent
            ? undefined
            : 'Sign in faster next time. You can still use an emailed code.'
        }
        needsCurrent={needsCurrent}
        email="demo@example.com"
        onSaved={() => setSaved(true)}
      />
    </main>
  );
}

/**
 * The Settings > Account password row and the "Add a password" prompt, as the
 * app mounts them: the real components inside the app's theme, user context
 * and toast region. The sign-in service is answered in the page (`?has_password=1`
 * for an account that already has one).
 */
function InAppFixture() {
  const hasPassword = params.has_password === '1';
  for (const [key, token] of Object.entries(themeCssVars(macroLightTheme)))
    document.documentElement.style.setProperty(key, token);
  document.documentElement.dataset.themeLight = 'true';
  const future = `h.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.s`;
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/jwt/refresh'))
      return Response.json({ access_token: future, refresh_token: 'refresh' });
    if (url.endsWith('/jwt/macro_api_token'))
      return Response.json({ macro_api_token: future });
    if (url.endsWith('/user/password') && (init?.method ?? 'GET') === 'GET')
      return Response.json({ has_password: hasPassword });
    return realFetch(input, init);
  };
  localStorage.setItem(
    'macroAccessToken',
    JSON.stringify({
      accessToken: future,
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
    })
  );
  queryClient.setQueryData(authKeys.userInfo.queryKey, {
    id: 'macro|demo@example.com',
    email: 'demo@example.com',
    authenticated: true,
  });
  // What a sign-in by code leaves for the app shell.
  if (page === 'prompt') rememberPasswordPrompt('offer');
  return (
    <QueryClientProvider client={queryClient}>
      <UserContextProvider>
        <Layer>
          <main class="mx-auto max-w-2xl bg-panel p-8 text-ink">
            <Show when={page === 'settings-password'}>
              <PasswordCard />
            </Show>
            <Show when={page === 'prompt'}>
              <SettingsCard>
                <p class="p-4 text-sm">Your workspace.</p>
              </SettingsCard>
              <PasswordPrompt />
            </Show>
          </main>
          <ImperativeDialogHost />
          <ToastRegion />
        </Layer>
      </UserContextProvider>
    </QueryClientProvider>
  );
}

render(() => <Fixture />, document.getElementById('root')!);
