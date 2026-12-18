import ArrowLeft from '@icon/system/regular/arrow-left.svg';
import ArrowRight from '@icon/system/regular/arrow-right.svg';
import { Show } from 'solid-js';
import { AuthButton, FormError, FormInput } from './form-fields';

export function EmailForm(props: {
  email: string;
  sending: boolean;
  error?: string;
  /** Signing in goes on to the password; signing up is sent a code. */
  nextIsPassword: boolean;
  onEmailInput: (value: string) => void;
  onSubmit: () => void;
  /** Absent when email is the only way to sign in. */
  onBack?: () => void;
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
      <Show when={!props.nextIsPassword}>
        <p class="text-xs text-ink-muted leading-snug">
          We’ll send a one-time code to verify.
        </p>
      </Show>
      <FormInput
        id="email"
        type="email"
        placeholder="you@company.com"
        value={props.email}
        onInput={props.onEmailInput}
      />
      <FormError message={props.error} />
      <AuthButton type="submit" disabled={props.sending}>
        Continue
        <ArrowRight class="size-5 shrink-0" />
      </AuthButton>
      <Show when={props.onBack}>
        {(onBack) => (
          <AuthButton variant="secondary" onClick={() => onBack()()}>
            <ArrowLeft class="size-5 shrink-0" />
            Back to sign-in options
          </AuthButton>
        )}
      </Show>
    </form>
  );
}
