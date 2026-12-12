import IconMicrosoft from '@icon/microsoft-color.svg';
import IconApple from '@icon/quewd-apple.svg';
import IconGoogle from '@icon/quewd-google.svg';
import { Show } from 'solid-js';
import { AuthButton } from './form-fields';

export function LoginPicker(props: {
  /** Sign in with Apple is required for App Store review and iOS-only. */
  showApple: boolean;
  showGoogle: boolean;
  showMicrosoft: boolean;
  onGoogle: () => void;
  onMicrosoft: () => void;
  onApple: () => void;
  onEmail: () => void;
}) {
  return (
    <div class="flex flex-col gap-3">
      <Show when={props.showGoogle}>
        <AuthButton autofocus onClick={props.onGoogle}>
          <IconGoogle
            viewBox="0 0 24 24"
            class="size-5 shrink-0"
            fill="currentColor"
            stroke="none"
            aria-hidden="true"
          />
          Continue with Google
        </AuthButton>
      </Show>
      <Show when={props.showMicrosoft}>
        <AuthButton variant="secondary" onClick={props.onMicrosoft}>
          <IconMicrosoft class="size-[18px] shrink-0" aria-hidden="true" />
          Continue with Microsoft
        </AuthButton>
      </Show>
      <Show when={props.showApple}>
        <AuthButton variant="secondary" onClick={props.onApple}>
          <IconApple
            viewBox="0 0 24 24"
            class="size-5 shrink-0"
            aria-hidden="true"
          />
          Continue with Apple
        </AuthButton>
      </Show>
      <AuthButton
        variant="secondary"
        autofocus={!props.showGoogle}
        onClick={props.onEmail}
      >
        Continue with email
      </AuthButton>
    </div>
  );
}
