import { SetPasswordDialog } from '@app/features/auth/components/set-password-dialog';
import { useEmail } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import { authServiceClient } from '@service-auth/client';
import { Button } from '@ui';
import { createResource, createSignal } from 'solid-js';
import { SettingsCard, SettingsRow } from '../primitives';

/** Set or change the password; the emailed code keeps working either way. */
export function PasswordCard() {
  const email = useEmail();
  const [status, { refetch }] = createResource(async () => {
    const result = await authServiceClient.getPasswordStatus();
    return result.isOk() ? result.value.has_password : undefined;
  });
  const [open, setOpen] = createSignal(false);
  const hasPassword = () => status() === true;
  return (
    <SettingsCard>
      <SettingsRow
        label="Password"
        description={
          hasPassword()
            ? 'Sign in with your email and password. You can still sign in with an emailed code.'
            : 'Add a password for faster sign-in. Without one you sign in with an emailed code.'
        }
      >
        <Button
          variant="secondary"
          size="sm"
          disabled={status.loading}
          onClick={() => setOpen(true)}
        >
          {hasPassword() ? 'Change password' : 'Add password'}
        </Button>
      </SettingsRow>
      <SetPasswordDialog
        open={open()}
        onOpenChange={setOpen}
        title={hasPassword() ? 'Change password' : 'Add a password'}
        needsCurrent={hasPassword()}
        email={email()}
        onSaved={() => fireAndForget(refetch(), 'password-card')}
      />
    </SettingsCard>
  );
}
