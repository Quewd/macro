import { OnboardingShell } from '@app/features/onboarding/components/onboarding-shell';
import { QuewdMarkTile } from '@app/features/onboarding/components/quewd-mark-icon';
import { type JSX, Show } from 'solid-js';

/** The centered sign-in card, framed and styled like onboarding's slides. */
export function LoginCard(props: {
  /** The header yields to the on-screen keyboard on phones. */
  compact: boolean;
  /** The agent signup page names what it creates. */
  agentSignup?: boolean;
  /** Sign-in offers sign-up to a visitor without an account. */
  onSignUp?: () => void;
  children: JSX.Element;
}) {
  return (
    <OnboardingShell>
      <div class="mx-auto flex w-full max-w-sm flex-col items-center text-center">
        <Show when={!props.compact}>
          <QuewdMarkTile />
          <h1
            tabindex="-1"
            class="mt-8 font-[Roboto_Slab_Variable] text-[30px] font-[315] leading-[1.2] tracking-[-.025em] outline-none [text-wrap:balance] sm:text-[36px]"
          >
            {props.agentSignup ? 'Sign up as an agent' : 'Sign in to Quewd'}
          </h1>
          <p class="mt-4 font-[Inter_Variable] text-sm leading-6 text-ink-muted sm:text-[15px]">
            {props.agentSignup
              ? 'Use your Google account or email address. Your SDK token comes next.'
              : 'Your work, all in one place.'}
          </p>
        </Show>
        <div
          class={props.compact ? 'w-full text-left' : 'mt-9 w-full text-left'}
        >
          {props.children}
        </div>
        <Show when={props.onSignUp}>
          {(signUp) => (
            <p class="mt-6 text-sm leading-6 text-ink-muted">
              New to Quewd?{' '}
              <button
                type="button"
                data-login-sign-up=""
                class="rounded-sm text-ink underline underline-offset-2 transition-colors hover:text-ink-muted focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-ink-muted"
                onClick={() => signUp()()}
              >
                Create an account
              </button>
            </p>
          )}
        </Show>
        <p class="mt-8 text-xs leading-5 text-ink-extra-muted [text-wrap:balance]">
          By continuing, you agree to our{' '}
          <a
            href="/terms"
            class="underline underline-offset-2 hover:text-ink-muted"
          >
            terms
          </a>{' '}
          and{' '}
          <a
            href="/privacy"
            class="underline underline-offset-2 hover:text-ink-muted"
          >
            privacy policy
          </a>
          .
        </p>
      </div>
    </OnboardingShell>
  );
}
