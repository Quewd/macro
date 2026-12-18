import { useKeyedPersistentToasts } from '@core/component/Toast/useKeyedPersistentToasts';
import { useEmail } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import LockIcon from '@icon/system/regular/lock-simple.svg';
import { authServiceClient } from '@service-auth/client';
import { createSignal, onMount } from 'solid-js';
import { SetPasswordDialog } from './components/set-password-dialog';
import {
  dismissPasswordPrompt,
  type PasswordPromptShow,
  passwordPromptDismissed,
  passwordPromptToShow,
  takePasswordPrompt,
} from './core/password-prompt';

/**
 * What follows a sign-in by emailed code. After "Forgot password?" it asks for
 * the new password straight away. Otherwise, for an account that has never
 * chosen a password, it offers once ("Add a password for faster sign-in");
 * "Not now" is remembered and Settings > Account stays the way in.
 */
export function PasswordPrompt() {
  const email = useEmail();
  const [show, setShow] = createSignal<PasswordPromptShow>('none');
  const [dialogOpen, setDialogOpen] = createSignal(false);

  onMount(() => {
    const intent = takePasswordPrompt();
    if (!intent) return;
    if (intent === 'reset') {
      setShow('reset');
      setDialogOpen(true);
      return;
    }
    if (passwordPromptDismissed()) return;
    fireAndForget(
      authServiceClient.getPasswordStatus().then((status) => {
        const next = passwordPromptToShow({
          intent,
          hasPassword: status.isOk() ? status.value.has_password : undefined,
          dismissed: passwordPromptDismissed(),
        });
        setShow(next);
      }),
      'password-prompt'
    );
  });

  useKeyedPersistentToasts({
    items: () => (show() === 'offer' && !dialogOpen() ? ['offer'] : []),
    key: (item) => item,
    toast: () => ({
      title: 'Add a password',
      icon: LockIcon,
      dismissLabel: 'Not now',
      content(): string {
        return 'Add a password for faster sign-in. You can still sign in with an emailed code.';
      },
      actions: [
        {
          label: 'Add password',
          icon: LockIcon,
          onClick: () => setDialogOpen(true),
        },
      ],
    }),
    onUserDismiss: () => {
      dismissPasswordPrompt();
      setShow('none');
    },
  });

  return (
    <SetPasswordDialog
      open={dialogOpen()}
      onOpenChange={setDialogOpen}
      title={show() === 'reset' ? 'Choose a new password' : 'Add a password'}
      description={
        show() === 'reset'
          ? 'You’re signed in. Choose a new password for next time.'
          : 'Sign in faster next time. You can still use an emailed code.'
      }
      needsCurrent={false}
      email={email()}
      dismissLabel={show() === 'reset' ? 'Skip' : 'Not now'}
      onDismiss={() => {
        if (show() === 'offer') dismissPasswordPrompt();
        setShow('none');
      }}
      onSaved={() => setShow('none')}
    />
  );
}
