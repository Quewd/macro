import ArrowRight from '@icon/system/regular/arrow-right.svg';
import { AuthButton, FormError, FormInput } from './form-fields';

/** Step two of signing in: the password, with a code as the way around it. */
export function PasswordForm(props: {
  email: string;
  password: string;
  signingIn: boolean;
  /** A code is being sent for the fallback or a reset. */
  sendingCode: boolean;
  error?: string;
  onPasswordInput: (value: string) => void;
  onSubmit: () => void;
  onEmailCode: () => void;
  onForgotPassword: () => void;
  onBack: () => void;
}) {
  return (
    <form
      noValidate
      class="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
    >
      <p class="text-xs text-ink-muted leading-snug">
        Signing in as{' '}
        <span class="ph-no-capture text-ink font-medium break-all">
          {props.email}
        </span>{' '}
        <button
          type="button"
          class="underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          onClick={() => props.onBack()}
        >
          Change
        </button>
      </p>
      <FormInput
        id="password"
        type="password"
        autocomplete="current-password"
        placeholder="Password"
        value={props.password}
        onInput={props.onPasswordInput}
      />
      <FormError message={props.error} />
      <AuthButton type="submit" disabled={props.signingIn || props.sendingCode}>
        Sign in
        <ArrowRight class="size-5 shrink-0" />
      </AuthButton>
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1 text-sm">
        <button
          type="button"
          class="text-ink underline underline-offset-2 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          disabled={props.signingIn || props.sendingCode}
          onClick={() => props.onEmailCode()}
        >
          Email me a code instead
        </button>
        <button
          type="button"
          class="text-ink-muted underline underline-offset-2 hover:text-ink disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          disabled={props.signingIn || props.sendingCode}
          onClick={() => props.onForgotPassword()}
        >
          Forgot password?
        </button>
      </div>
    </form>
  );
}
