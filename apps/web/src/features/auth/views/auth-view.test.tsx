import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthIntent } from '../context/auth-context';
import type { FakeAuthWorld } from '../tests/fake-auth-context';
import { renderWithFakeAuth } from '../tests/render';
import { AuthView, type SignupJourneySlots } from './auth-view';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup(
  options: {
    intent?: AuthIntent;
    world?: Partial<FakeAuthWorld>;
    initialEmail?: string;
    autoStart?: boolean;
    token?: string;
    ssoFallbackNotice?: string;
    showGoogle?: boolean;
    showMicrosoft?: boolean;
    signupJourney?: (slots: SignupJourneySlots) => ReturnType<typeof Journey>;
  } = {}
) {
  const verified = vi.fn();
  const signIn = vi.fn();
  const signUp = vi.fn();
  const { fake } = renderWithFakeAuth(
    () => (
      <AuthView
        intent={options.intent ?? 'login'}
        showApple={false}
        compact={false}
        initialEmail={options.initialEmail}
        autoStart={options.autoStart}
        token={options.token}
        ssoFallbackNotice={options.ssoFallbackNotice}
        showGoogle={options.showGoogle}
        showMicrosoft={options.showMicrosoft}
        onVerified={verified}
        onSignIn={signIn}
        onSignUp={signUp}
        signupJourney={options.signupJourney}
        signedIn={(user) => (
          <p data-testid="signed-in">
            {user().email} {user().tutorialComplete ? 'returning' : 'new'}
          </p>
        )}
      />
    ),
    options.world
  );
  return { fake, verified, signIn, signUp };
}

/** As `setup`, but the session code can arrive after the view has mounted. */
function setupWithTokenSignal(
  options: {
    world?: Partial<FakeAuthWorld>;
    /** Replaces the fake backend's redemption, e.g. to make it reject. */
    redeem?: (token: string) => Promise<boolean>;
  } = {}
) {
  const [token, setToken] = createSignal<string | undefined>(undefined);
  const { fake } = renderWithFakeAuth(
    () => (
      <AuthView
        intent="login"
        showApple={false}
        compact={false}
        token={token()}
        signedIn={(user) => (
          <p data-testid="signed-in">
            {user().email} {user().tutorialComplete ? 'returning' : 'new'}
          </p>
        )}
      />
    ),
    options.world
  );
  // Safe after render: the effect's first run sees no code and returns early,
  // so nothing redeems until setToken.
  if (options.redeem) fake.context.redeemSessionToken = options.redeem;
  return { fake, setToken };
}

const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
// Stepper swaps steps on the next frame, so each step is awaited.
const typeEmail = async (value: string) =>
  fireEvent.input(await screen.findByPlaceholderText('you@company.com'), {
    target: { value },
  });
/** Sign-in asks for a password first; this takes the emailed code instead. */
const emailCodeInstead = async (waitForCode = true) => {
  fireEvent.click(
    await screen.findByRole('button', { name: 'Email me a code instead' })
  );
  if (waitForCode) await screen.findByLabelText(/code/i);
};
const typeCode = async (value: string) =>
  fireEvent.input(await screen.findByLabelText(/code/i), {
    target: { value },
  });

describe('sign-up link', () => {
  it('sign-in offers a new visitor sign-up', () => {
    const { signUp } = setup();
    click('Create an account');
    expect(signUp).toHaveBeenCalledOnce();
  });

  it('is gone once a code is being entered', async () => {
    setup();
    click('Continue with email');
    await typeEmail('visitor@example.com');
    click('Continue');
    await emailCodeInstead();
    await screen.findByText('visitor@example.com');
    expect(
      screen.queryByRole('button', { name: 'Create an account' })
    ).toBeNull();
  });

  it('the agent signup page does not', () => {
    setup({ intent: 'agent-signup' });
    expect(
      screen.queryByRole('button', { name: 'Create an account' })
    ).toBeNull();
  });
});

describe('agent signup', () => {
  it('asks for an agent account by email', async () => {
    const { fake } = setup({ intent: 'agent-signup' });

    click('Continue with email');
    await typeEmail('agent@signup.test');
    click('Continue');
    await screen.findByText('agent@signup.test');

    expect(fake.calls()).toContain('sendAgentCode:agent@signup.test');
  });

  it('asks for an agent account through Google', async () => {
    const { fake } = setup({ intent: 'agent-signup' });

    click('Continue with Google');

    await waitFor(() =>
      expect(fake.calls()).toContain('sso:google:agent-signup')
    );
  });
});

describe('email sign-in', () => {
  it('updates a signed-in viewer without remounting their workspace on session refresh', () => {
    const { fake } = setup({
      world: {
        user: {
          id: 'macro|member@acme.com',
          email: 'member@acme.com',
          tutorialComplete: false,
          isAgent: false,
        },
      },
    });
    const workspace = screen.getByTestId('signed-in');

    fake.update((draft) => {
      if (draft.user) draft.user.tutorialComplete = true;
    });

    expect(screen.getByTestId('signed-in')).toBe(workspace);
    expect(workspace.textContent).toBe('member@acme.com returning');

    fake.update((draft) => {
      draft.user = {
        id: 'macro|another@acme.com',
        email: 'another@acme.com',
        tutorialComplete: false,
        isAgent: false,
      };
    });
    expect(screen.getByTestId('signed-in')).not.toBe(workspace);
    expect(screen.getByTestId('signed-in').textContent).toBe(
      'another@acme.com new'
    );
  });

  it('sends a code, verifies it, and hands off to the signed-in view', async () => {
    const { fake, verified } = setup();
    click('Continue with email');
    await typeEmail('returning@acme.com');
    click('Continue');
    await emailCodeInstead();
    await screen.findByText('returning@acme.com');
    await typeCode('424242');
    await screen.findByTestId('signed-in');
    expect(screen.getByTestId('signed-in').textContent).toBe(
      'returning@acme.com returning'
    );
    expect(fake.calls()).toEqual(
      expect.arrayContaining([
        'pageView:login',
        'sendCode:returning@acme.com',
        'verify:returning@acme.com:424242',
        'completeLogin',
        'identify:macro|returning@acme.com',
      ])
    );
    expect(fake.events()).toContainEqual({
      event: 'login',
      data: { method: 'email' },
    });
    expect(verified).toHaveBeenCalledOnce();
  });

  it('keeps the verify step open on a wrong code', async () => {
    setup();
    click('Continue with email');
    await typeEmail('returning@acme.com');
    click('Continue');
    await emailCodeInstead();
    await screen.findByText('returning@acme.com');
    await typeCode('000000');
    await screen.findByText('Invalid code.');
    await typeCode('424242');
    await screen.findByTestId('signed-in');
  });

  // Every check counts against the auth service's per-address attempt limit.
  it('checks each entered code once, even when Verify is tapped after a miss', async () => {
    const { fake } = setup();
    click('Continue with email');
    await typeEmail('returning@acme.com');
    click('Continue');
    await emailCodeInstead();
    await screen.findByText('returning@acme.com');
    for (const wrong of ['000000', '111111', '222222']) {
      await typeCode(wrong);
      await screen.findByText('Invalid code.');
      expect(screen.getByLabelText(/code/i)).toHaveProperty('value', '');
      click(/^Verify/);
    }
    await typeCode('424242');
    await screen.findByTestId('signed-in');
    expect(fake.calls().filter((call) => call.startsWith('verify:'))).toEqual([
      'verify:returning@acme.com:000000',
      'verify:returning@acme.com:111111',
      'verify:returning@acme.com:222222',
      'verify:returning@acme.com:424242',
    ]);
  });

  it('says to wait when code checks are rate-limited, and keeps the code to retry', async () => {
    const { fake } = setup({
      world: { codeAttempts: { 'returning@acme.com': 5 } },
    });
    click('Continue with email');
    await typeEmail('returning@acme.com');
    click('Continue');
    await emailCodeInstead();
    await screen.findByText('returning@acme.com');
    await typeCode('424242');
    await screen.findByText(
      'Too many attempts. Wait a minute, then try again.'
    );
    expect(screen.queryByText('Invalid code.')).toBeNull();
    expect(screen.getByLabelText(/code/i)).toHaveProperty('value', '424242');

    fake.update((draft) => {
      draft.codeAttempts = {};
    });
    click(/^Verify/);
    await screen.findByTestId('signed-in');
  });

  it('lets the user resend after the countdown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { fake } = setup();
    click('Continue with email');
    await typeEmail('returning@acme.com');
    click('Continue');
    await emailCodeInstead();
    await screen.findByText('returning@acme.com');
    expect(
      screen.getByRole('button', { name: /Resend \(45\)/ })
    ).toHaveProperty('disabled', true);
    await vi.advanceTimersByTimeAsync(45_000);
    click('Resend');
    await waitFor(() =>
      expect(
        fake.calls().filter((c) => c === 'sendCode:returning@acme.com')
      ).toHaveLength(2)
    );
  });

  it('goes back from verify to the email step, and from there to the picker', async () => {
    setup();
    click('Continue with email');
    await typeEmail('returning@acme.com');
    click('Continue');
    await emailCodeInstead();
    await screen.findByText('returning@acme.com');
    click('Change email');
    await screen.findByPlaceholderText('Password');
    click('Change');
    await screen.findByPlaceholderText('you@company.com');
    click('Back to sign-in options');
    await screen.findByRole('button', { name: 'Continue with Google' });
  });

  it('signs straight in from a dev persona link when the backend returns the code', async () => {
    setup({
      initialEmail: 'returning@acme.com',
      autoStart: true,
      world: { autoCode: true },
    });
    await screen.findByTestId('signed-in');
  });

  it('shows the server’s reason when sending fails', async () => {
    setup({ world: { failures: { sendCode: 'Email is not allowed.' } } });
    click('Continue with email');
    await typeEmail('blocked@acme.com');
    click('Continue');
    await emailCodeInstead(false);
    await screen.findByText('Email is not allowed.');
  });
});

describe('single sign-on', () => {
  it('starts Google with the page’s intent', async () => {
    const { fake } = setup({ intent: 'login' });
    click('Continue with Google');
    await screen.findByTestId('signed-in');
    expect(fake.calls()).toContain('sso:google:login');
  });

  it('records the email choice as a sign-up click on /signup', () => {
    const { fake } = setup({ intent: 'signup' });
    click('Continue with email');
    expect(fake.events()).toContainEqual({
      event: 'sign_up_click',
      data: { method: 'email' },
    });
  });

  it('redeems the session code an SSO return put on the URL', async () => {
    setup({
      token: 'tok-1',
      world: { sessionTokens: { 'tok-1': 'sso@acme.com' } },
    });
    await screen.findByText('sso@acme.com new');
  });

  // The desktop app is already parked on the signed-out route when the
  // `quewd://` auth callback comes back, so the session code arrives as a
  // query-only navigation that never remounts this view.
  it('redeems a session code that arrives after mount', async () => {
    const { setToken } = setupWithTokenSignal({
      world: { sessionTokens: { 'tok-deep-link': 'sso@acme.com' } },
    });
    await screen.findByRole('button', { name: 'Continue with Google' });

    setToken('tok-deep-link');

    await screen.findByText('sso@acme.com new');
  });

  it('redeems a late session code only once', async () => {
    const { fake, setToken } = setupWithTokenSignal({
      world: { sessionTokens: { 'tok-deep-link': 'sso@acme.com' } },
    });
    setToken('tok-deep-link');
    await screen.findByText('sso@acme.com new');

    setToken('tok-deep-link');

    await waitFor(() =>
      expect(
        fake.calls().filter((call) => call === 'redeem:tok-deep-link')
      ).toHaveLength(1)
    );
  });

  // Redemption re-primes the session after the network call, so it can reject
  // rather than answer false — that must still tell the user.
  it('reports a session code whose redemption throws', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const { fake, setToken } = setupWithTokenSignal({
      redeem: () => Promise.reject(new Error('network down')),
    });

    setToken('tok-deep-link');

    await waitFor(() =>
      expect(fake.notifications()).toEqual(['Sign-in failed. Try again.'])
    );
    consoleError.mockRestore();
  });

  it('reports a session code that cannot be redeemed', async () => {
    const { fake } = setup({ token: 'expired' });
    await waitFor(() =>
      expect(fake.notifications()).toEqual(['Sign-in failed. Try again.'])
    );
    expect(
      screen.getByRole('button', { name: 'Continue with Google' })
    ).toBeTruthy();
  });
});

let googleSignup: Promise<void> | undefined;

function Journey(props: SignupJourneySlots) {
  return (
    <section>
      <button
        type="button"
        onClick={() => {
          googleSignup = props.onGoogle?.();
        }}
      >
        Connect work email
      </button>
      <button type="button" onClick={props.onSignIn}>
        Sign in instead
      </button>
      <p data-testid="showing-email">{String(props.showingEmail)}</p>
      {props.emailForm}
    </section>
  );
}

describe('desktop sign-up', () => {
  it('without Google set up, hands the slides no Google sign-up and an email form that sends a code', async () => {
    let slots: SignupJourneySlots | undefined;
    const { fake } = setup({
      intent: 'signup',
      showGoogle: false,
      signupJourney: (given) => {
        slots = given;
        return <Journey {...given} />;
      },
    });
    expect(slots?.onGoogle).toBeUndefined();
    await typeEmail('ada@example.com');
    click('Continue');
    await waitFor(() =>
      expect(fake.calls()).toContain('sendCode:ada@example.com')
    );
  });

  it('hands onboarding’s slides a Google sign-up and no email form until chosen', async () => {
    const { fake } = setup({
      intent: 'signup',
      signupJourney: (slots) => <Journey {...slots} />,
    });
    expect(screen.getByTestId('showing-email').textContent).toBe('false');
    expect(screen.queryByPlaceholderText('you@company.com')).toBeNull();
    click('Connect work email');
    await screen.findByText('new@acme.com new');
    expect(fake.calls()).toContain('sso:google:signup');
    await googleSignup;
  });

  it('shows the email form inside the slides for an emailed sign-up link', () => {
    setup({
      intent: 'signup',
      initialEmail: 'invitee@acme.com',
      signupJourney: (slots) => <Journey {...slots} />,
    });
    expect(screen.getByTestId('showing-email').textContent).toBe('true');
    expect(screen.getByDisplayValue('invitee@acme.com')).toBeTruthy();
  });

  it('lets the slides send a returning visitor to sign in', () => {
    const { signIn } = setup({
      intent: 'signup',
      signupJourney: (slots) => <Journey {...slots} />,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in instead' }));
    expect(signIn).toHaveBeenCalledOnce();
  });

  it('holds a pending frame while the session resolves, then shows the signed-out slides', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithFakeAuth(
      () => (
        <AuthView
          intent="signup"
          showApple={false}
          compact={false}
          signupJourney={(slots) => <Journey {...slots} />}
          pending={() => <p data-testid="pending">Loading</p>}
          signedIn={() => <p data-testid="signed-in" />}
        />
      ),
      {},
      { sessionLatencyMs: 300 }
    );
    expect(screen.getByTestId('pending')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Connect work email' })
    ).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    await screen.findByRole('button', { name: 'Connect work email' });
    expect(screen.queryByTestId('pending')).toBeNull();
  });
});

describe('provider buttons', () => {
  it('hides Google and Microsoft when neither is set up, leaving email', async () => {
    const { fake } = setup({ showGoogle: false, showMicrosoft: false });
    expect(
      screen.queryByRole('button', { name: 'Continue with Google' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Continue with Microsoft' })
    ).toBeNull();
    click('Continue with email');
    await typeEmail('ada@example.com');
    click('Continue');
    await emailCodeInstead();
    await waitFor(() =>
      expect(fake.calls()).toContain('sendCode:ada@example.com')
    );
  });

  it('shows each button once its provider is set up', () => {
    setup({ showGoogle: true, showMicrosoft: true });
    expect(
      screen.getByRole('button', { name: 'Continue with Google' })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Continue with Microsoft' })
    ).toBeTruthy();
  });
});

describe('after a failed provider sign-in', () => {
  it('opens on the email step, says why, and still sends a code', async () => {
    const { fake } = setup({
      intent: 'signup',
      ssoFallbackNotice:
        'Your organization needs an admin to approve Quewd. Continue with your email instead.',
    });
    expect(
      screen.getByText(
        'Your organization needs an admin to approve Quewd. Continue with your email instead.'
      )
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Continue with Microsoft' })
    ).toBeNull();
    await typeEmail('ada@example.com');
    click('Continue');
    await waitFor(() =>
      expect(fake.calls()).toContain('sendCode:ada@example.com')
    );
  });
});

describe('a server with no provider set up', () => {
  it('shows the email form without a way back to sign-in options', async () => {
    setup({ showGoogle: false });

    click('Continue with email');
    await screen.findByPlaceholderText(/^you@/);
    expect(
      screen.queryByRole('button', { name: 'Back to sign-in options' })
    ).toBeNull();
  });

  it('keeps the way back while one provider is on', async () => {
    setup({ showGoogle: false, showMicrosoft: true });

    click('Continue with email');
    await screen.findByPlaceholderText(/^you@/);
    click('Back to sign-in options');
    await screen.findByRole('button', { name: 'Continue with Microsoft' });
  });
});

describe('password sign-in', () => {
  const world = {
    accounts: { 'returning@example.com': { tutorialComplete: true } },
    passwordAccounts: { 'returning@example.com': 'hunter2-hunter2' },
  } satisfies Partial<FakeAuthWorld>;
  const typePassword = async (value: string) =>
    fireEvent.input(await screen.findByPlaceholderText('Password'), {
      target: { value },
    });
  const toPassword = async (email = 'returning@example.com') => {
    click('Continue with email');
    await typeEmail(email);
    click('Continue');
    await screen.findByPlaceholderText('Password');
  };

  it('asks for the password after the email, without sending a code', async () => {
    const { fake } = setup({ world });
    await toPassword();

    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Email me a code instead' })
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Forgot password?' })
    ).toBeTruthy();
    expect(fake.calls().some((call) => call.startsWith('sendCode'))).toBe(
      false
    );
  });

  it('sends the store-review account straight to its code, with no password step', async () => {
    const { fake } = setup({
      world: {
        accounts: { 'reviewer@example.com': { tutorialComplete: true } },
        codeOnlyAddresses: ['reviewer@example.com'],
      },
    });
    click('Continue with email');
    await typeEmail('reviewer@example.com');
    click('Continue');

    await screen.findByLabelText(/code/i);
    expect(screen.queryByPlaceholderText('Password')).toBeNull();
    expect(fake.calls()).toContain('sendCode:reviewer@example.com');
  });

  it('signs in with the right password', async () => {
    const { fake, verified } = setup({ world });
    await toPassword();
    await typePassword('hunter2-hunter2');
    click('Sign in');

    await screen.findByTestId('signed-in');
    expect(screen.getByTestId('signed-in').textContent).toBe(
      'returning@example.com returning'
    );
    expect(fake.calls()).toEqual(
      expect.arrayContaining([
        'password:returning@example.com',
        'completeLogin',
        'identify:macro|returning@example.com',
      ])
    );
    await waitFor(() =>
      expect(fake.events()).toContainEqual({
        event: 'login',
        data: { method: 'email' },
      })
    );
    expect(verified).toHaveBeenCalledOnce();
  });

  it('refuses a wrong password and stays on the step', async () => {
    setup({ world });
    await toPassword();
    await typePassword('not-it');
    click('Sign in');

    await screen.findByText(/Incorrect email or password/);
    expect(screen.queryByTestId('signed-in')).toBeNull();
    expect(screen.getByPlaceholderText('Password')).toHaveProperty('value', '');
  });

  it('words an unknown email exactly like a wrong password', async () => {
    setup({ world });
    await toPassword('nobody@example.com');
    await typePassword('whatever-it-is');
    click('Sign in');

    const message = (await screen.findByRole('alert')).textContent;
    cleanup();

    setup({ world });
    await toPassword();
    await typePassword('not-it');
    click('Sign in');
    expect((await screen.findByRole('alert')).textContent).toBe(message);
  });

  it('says to wait once the address is locked, and the code still works', async () => {
    const { fake } = setup({
      world: { ...world, passwordFailureLimit: 2 },
    });
    await toPassword();
    for (const attempt of ['a', 'b']) {
      await typePassword(attempt);
      click('Sign in');
      await screen.findByText(/Incorrect email or password/);
    }
    // Even the right password is refused while locked.
    await typePassword('hunter2-hunter2');
    click('Sign in');
    await screen.findByText(/Too many tries/);
    expect(screen.queryByTestId('signed-in')).toBeNull();

    await emailCodeInstead();
    await typeCode('424242');
    await screen.findByTestId('signed-in');
    expect(fake.calls()).toContain('sendCode:returning@example.com');
  });

  it('asks for a password before submitting nothing', async () => {
    const { fake } = setup({ world });
    await toPassword();
    click('Sign in');

    await screen.findByText('Enter your password.');
    expect(fake.calls().some((call) => call.startsWith('password:'))).toBe(
      false
    );
  });

  it('emails a code instead, and Back returns to the password', async () => {
    const { fake } = setup({ world });
    await toPassword();
    await emailCodeInstead();
    expect(fake.calls()).toContain('sendCode:returning@example.com');
    click('Change email');
    await screen.findByPlaceholderText('Password');
  });

  it('forgot password sends a code to reset with', async () => {
    const { fake } = setup({ world });
    await toPassword();
    click('Forgot password?');

    await screen.findByLabelText(/code/i);
    expect(fake.calls()).toContain('resetCode:returning@example.com');
    await typeCode('424242');
    await screen.findByTestId('signed-in');
  });

  it('signing up skips the password and goes straight to the code', async () => {
    const { fake } = setup({ intent: 'signup', world });
    click('Continue with email');
    await typeEmail('fresh@example.com');
    click('Continue');

    await screen.findByLabelText(/code/i);
    expect(fake.calls()).toContain('sendCode:fresh@example.com');
    expect(screen.queryByPlaceholderText('Password')).toBeNull();
  });
});
