import { useSsoLogin } from '@app/features/auth/useSsoLogin';
import { GOOGLE_IDP } from '@core/auth/email';
import IconGoogle from '@icon/quewd-google.svg';
import { useNavigate } from '@solidjs/router';
import { Button } from '@ui';

/**
 * Onboarding step 0 — create the account with a Google sign-in, which asks for
 * identity only; inboxes are connected on the next step. There is no Continue
 * button here: once the SSO flow completes `useIsAuthenticated()` flips true
 * and `MobileOnboarding` auto-advances to the next step.
 */
export function OnboardingCreateAccount() {
  const navigate = useNavigate();
  const startSsoLogin = useSsoLogin({ signupMode: true });

  return (
    <div class="flex flex-col gap-6">
      <div class="flex flex-col gap-4">
        <h1 class="text-2xl font-semibold tracking-tight text-ink">
          Welcome to Quewd
        </h1>
        <p class="text-sm/relaxed text-ink-muted">
          Create your account with Google. Quewd sees only your name, email
          address, and photo.
        </p>
        <p class="text-sm/relaxed text-ink-muted">
          You can connect an inbox next, if you want to.
        </p>
      </div>

      <div class="flex flex-col gap-2 pt-2">
        <Button
          variant="secondary"
          size="xl"
          onClick={() => startSsoLogin(GOOGLE_IDP)}
        >
          <IconGoogle class="size-5" />
          Continue with Google
        </Button>
        <button
          type="button"
          class="self-start pt-4 text-xs text-ink-muted/70 underline hover:text-ink/70"
          onClick={() => navigate('/signup')}
        >
          Use email instead
        </button>
      </div>
    </div>
  );
}
