import { openExternalUrl } from '@core/util/url';
import { authServiceClient } from '@service-auth/client';
import { findTooManyPendingLinks } from '@service-auth/pending-links-refusal';
import {
  Button,
  Dialog,
  Input,
  type ManagedDialogProps,
  openDialog,
  Panel,
} from '@ui';
import { createSignal, createUniqueId, type Owner, Show } from 'solid-js';
import { APPLE_ACCOUNT_URL } from './connect-providers';

/** What connecting an iCloud inbox ended with. */
export type IcloudConnectOutcome =
  | { kind: 'connected'; linkId: string }
  | { kind: 'payment-required' }
  | { kind: 'too-many-pending'; retryAt: Date | undefined };

/** The message for a refused or failed attempt; the form stays open. */
export function icloudConnectErrorMessage(code: string | undefined): string {
  switch (code) {
    case 'ICLOUD_INVALID_LOGIN':
      return 'Enter your iCloud Mail address and an app-specific password like abcd-efgh-ijkl-mnop.';
    case 'ICLOUD_REJECTED':
      return 'Apple didn’t accept that address and app-specific password. Check both, or make a new password at Apple.';
    case 'ICLOUD_UNAVAILABLE':
      return 'iCloud Mail didn’t answer. Try again in a moment.';
    default:
      return 'Couldn’t connect iCloud Mail. Try again.';
  }
}

function IcloudConnectDialog(
  props: ManagedDialogProps & {
    onDone: (outcome: IcloudConnectOutcome) => void;
  }
) {
  const id = createUniqueId();
  const [email, setEmail] = createSignal('');
  const [password, setPassword] = createSignal('');
  const [error, setError] = createSignal<string>();
  const [pending, setPending] = createSignal(false);
  const canSubmit = () =>
    !pending() && email().trim().length > 0 && password().trim().length > 0;

  const submit = async () => {
    if (!canSubmit()) return;
    setPending(true);
    setError(undefined);
    const result = await authServiceClient.connectIcloud({
      email: email().trim(),
      appPassword: password().trim(),
    });
    setPending(false);
    if (result.isOk()) {
      // The password leaves the page with the dialog.
      setPassword('');
      props.onDone({ kind: 'connected', linkId: result.value.link_id });
      return;
    }
    const codes = result.error.map((error) => error.code);
    if (codes.includes('PAYMENT_REQUIRED')) {
      props.onDone({ kind: 'payment-required' });
      return;
    }
    const tooMany = findTooManyPendingLinks(result.error);
    if (tooMany) {
      props.onDone({ kind: 'too-many-pending', retryAt: tooMany.retryAt });
      return;
    }
    setError(
      icloudConnectErrorMessage(codes.find((c) => c.startsWith('ICLOUD_')))
    );
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      position="center"
      class="w-120 max-w-[calc(100vw-2rem)]"
    >
      <Panel depth={2} class="rounded-xl">
        <Panel.Header class="px-6">
          <Dialog.Title class="text-ink text-sm font-semibold">
            Connect iCloud Mail
          </Dialog.Title>
        </Panel.Header>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Panel.Body class="p-6 font-sans flex flex-col gap-4">
            <Dialog.Description class="text-ink-muted text-sm/tight">
              Use an app-specific password from Apple, never your Apple Account
              password. Quewd stores it encrypted and uses it only to read and
              send this inbox's mail.
            </Dialog.Description>
            <div class="flex flex-col gap-1.5">
              <label for={`${id}-email`} class="text-xs font-medium text-ink">
                iCloud Mail address
              </label>
              <Input
                id={`${id}-email`}
                type="email"
                autocomplete="email"
                autofocus
                value={email()}
                onInput={(event) => setEmail(event.currentTarget.value)}
              />
            </div>
            <div class="flex flex-col gap-1.5">
              <label
                for={`${id}-password`}
                class="text-xs font-medium text-ink"
              >
                App-specific password
              </label>
              <Input
                id={`${id}-password`}
                type="password"
                autocomplete="new-password"
                placeholder="abcd-efgh-ijkl-mnop"
                value={password()}
                onInput={(event) => setPassword(event.currentTarget.value)}
              />
              <Button
                type="button"
                variant="link"
                size="sm"
                class="self-start"
                onClick={() => openExternalUrl(APPLE_ACCOUNT_URL)}
              >
                Make an app-specific password at Apple
              </Button>
            </div>
            <Show when={error()}>
              {(message) => (
                <p role="alert" class="text-sm text-failure">
                  {message()}
                </p>
              )}
            </Show>
          </Panel.Body>
          <Panel.Footer class="justify-end gap-2 px-6 py-3">
            <Button
              type="button"
              variant="ghost"
              disabled={pending()}
              onClick={() => props.onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={!canSubmit()}>
              {pending() ? 'Connecting…' : 'Connect'}
            </Button>
          </Panel.Footer>
        </form>
      </Panel>
    </Dialog>
  );
}

/** Asks for the iCloud address and app-specific password; resolves when the dialog closes. */
export async function connectIcloud(
  owner: Owner | null
): Promise<IcloudConnectOutcome | undefined> {
  let outcome: IcloudConnectOutcome | undefined;
  const handle = openDialog(
    IcloudConnectDialog,
    {
      onDone: (done: IcloudConnectOutcome) => {
        outcome = done;
        handle.close();
      },
    },
    { owner }
  );
  await handle.closed;
  return outcome;
}
