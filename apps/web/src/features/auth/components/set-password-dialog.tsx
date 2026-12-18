import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { authServiceClient } from '@service-auth/client';
import { Button, Dialog, Panel } from '@ui';
import { createSignal, Show } from 'solid-js';
import { passwordFormProblem } from '../core/password-change';

const FIELD =
  'settings-input w-full rounded-lg border border-edge bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-placeholder';

/**
 * Choose a password, or change it. Right after a sign-in by code (which is how
 * "Forgot password?" works) no current password is asked for; a change from
 * Settings asks for it. A refusal shows the sign-in service's own words.
 */
export function SetPasswordDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Ask for the current password: a change rather than a first choice or a reset. */
  needsCurrent: boolean;
  /** The secondary button, e.g. "Not now". Defaults to Cancel. */
  dismissLabel?: string;
  onDismiss?: () => void;
  onSaved: () => void;
}) {
  const [current, setCurrent] = createSignal('');
  const [password, setPassword] = createSignal('');
  const [confirm, setConfirm] = createSignal('');
  const [error, setError] = createSignal<string>();
  const [saving, setSaving] = createSignal(false);

  const reset = () => {
    setCurrent('');
    setPassword('');
    setConfirm('');
    setError();
  };

  const save = async () => {
    if (saving()) return;
    const problem = passwordFormProblem({
      password: password(),
      confirm: confirm(),
      needsCurrent: props.needsCurrent,
      current: current(),
    });
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError();
    try {
      const result = await authServiceClient.setPassword({
        password: password(),
        currentPassword: props.needsCurrent ? current() : undefined,
      });
      if (result.isErr()) {
        setError(result.error[0]?.message ?? 'Couldn’t save your password.');
        return;
      }
      toast.success('Password saved');
      reset();
      props.onSaved();
      props.onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) reset();
        props.onOpenChange(open);
      }}
      position="center"
      class="w-120 max-w-[calc(100vw-2rem)]"
    >
      <Panel depth={2} class="rounded-xl">
        <Panel.Header class="px-6">
          <Dialog.Title class="text-ink text-sm font-semibold">
            {props.title}
          </Dialog.Title>
        </Panel.Header>
        <Panel.Body class="p-6 font-sans">
          <form
            noValidate
            class="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              fireAndForget(save(), 'set-password');
            }}
          >
            <Show when={props.description}>
              <Dialog.Description class="text-ink-muted text-sm/tight">
                {props.description}
              </Dialog.Description>
            </Show>
            <Show when={props.needsCurrent}>
              <input
                type="password"
                autocomplete="current-password"
                placeholder="Current password"
                aria-label="Current password"
                class={FIELD}
                value={current()}
                onInput={(event) => setCurrent(event.currentTarget.value)}
              />
            </Show>
            <input
              type="password"
              autocomplete="new-password"
              placeholder="New password"
              aria-label="New password"
              class={FIELD}
              value={password()}
              onInput={(event) => setPassword(event.currentTarget.value)}
            />
            <input
              type="password"
              autocomplete="new-password"
              placeholder="Confirm new password"
              aria-label="Confirm new password"
              class={FIELD}
              value={confirm()}
              onInput={(event) => setConfirm(event.currentTarget.value)}
            />
            <Show when={error()}>
              <p role="alert" class="text-xs text-failure leading-snug">
                {error()}
              </p>
            </Show>
            <div class="pt-2 flex items-center justify-end gap-3">
              <Button
                variant="ghost"
                disabled={saving()}
                onClick={() => {
                  props.onDismiss?.();
                  props.onOpenChange(false);
                }}
              >
                {props.dismissLabel ?? 'Cancel'}
              </Button>
              <Button type="submit" disabled={saving()}>
                Save password
              </Button>
            </div>
          </form>
        </Panel.Body>
      </Panel>
    </Dialog>
  );
}
