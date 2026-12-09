import QuewdMark from '@icon/macro-logo.svg';
import MailIcon from '@icon/system/regular/envelope-simple.svg';
import KeyIcon from '@icon/system/regular/key.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import { fetchEmailConnectionProviders } from '@queries/auth/outlook-link';
import {
  Button,
  Dialog,
  type ManagedDialogProps,
  openDialog,
  Panel,
} from '@ui';
import {
  createEffect,
  createSignal,
  For,
  type JSX,
  type Owner,
  onCleanup,
  runWithOwner,
  Show,
} from 'solid-js';
import {
  APPLE_ACCOUNT_URL,
  type ConnectProviderRow,
  connectProviderRows,
  ICLOUD_REQUIREMENTS,
} from './connect-providers';
import { OutlookBetaBadge } from './OutlookBetaBadge';
import { ProviderLogo } from './ProviderLogo';

export type EmailProvider = 'GMAIL' | 'OUTLOOK';

/** What the person came to connect, named by the entry point they used. */
export type ConnectPurpose = 'email' | 'calendar';

/**
 * Shared provider choice for onboarding, empty states and additional inboxes.
 * Outlook appears only when the server offers it to this user. Opened from a
 * calendar entry point it is titled for the calendar; the body still says the
 * email comes with it. iCloud is listed but has no server support yet, so it
 * opens an explanation and never calls `onSelect`.
 */
export function EmailProviderDialog(
  props: ManagedDialogProps & {
    onSelect: (provider: EmailProvider) => void;
    disabled?: boolean;
    outlookAvailable: boolean;
    purpose?: ConnectPurpose;
  }
) {
  const [showingIcloud, setShowingIcloud] = createSignal(false);
  createEffect(() => {
    if (!props.open) setShowingIcloud(false);
  });
  const choose = (row: ConnectProviderRow) => {
    if (row.id === 'ICLOUD') setShowingIcloud(true);
    else props.onSelect(row.id);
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
            <Show when={!showingIcloud()} fallback="Connect iCloud Mail">
              <Show
                when={props.purpose === 'calendar'}
                fallback="Connect email"
              >
                Connect calendar
              </Show>
            </Show>
          </Dialog.Title>
        </Panel.Header>
        <Show
          when={!showingIcloud()}
          fallback={
            <IcloudNotice
              onBack={() => setShowingIcloud(false)}
              onClose={() => props.onOpenChange(false)}
            />
          }
        >
          <Panel.Body class="p-6 font-sans flex flex-col gap-3">
            <Dialog.Description class="text-ink-muted text-sm/tight">
              <Show
                when={props.outlookAvailable}
                fallback="Connect a Gmail or Google Workspace account."
              >
                Connect Gmail, Outlook.com, or an individual Microsoft 365
                account.
              </Show>
            </Dialog.Description>
            <p class="text-ink-muted text-sm/tight">
              Quewd connects an account's email and calendar together, so keep
              the email permissions checked on the provider's screen.
            </p>
            <div class="flex flex-col">
              <For
                each={connectProviderRows({
                  outlookAvailable: props.outlookAvailable,
                })}
              >
                {(row, index) => (
                  <button
                    type="button"
                    aria-label={row.name}
                    disabled={props.disabled}
                    onClick={() => choose(row)}
                    class="group flex min-h-16 w-full items-center gap-3 py-3 text-left outline-hidden disabled:opacity-50"
                    classList={{ 'border-t border-edge': index() > 0 }}
                  >
                    <ProviderLogo provider={row.id} />
                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span class="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                        {row.name}
                        <Show when={row.beta}>
                          <OutlookBetaBadge />
                        </Show>
                      </span>
                      <span class="text-xs text-ink-muted">{row.detail}</span>
                    </span>
                    <span
                      aria-hidden="true"
                      class="flex size-8 shrink-0 items-center justify-center rounded-full border border-edge text-ink touch:size-11 group-hover:bg-hover group-focus-visible:ring-2 group-focus-visible:ring-accent [&_svg]:size-4"
                    >
                      <PlusIcon />
                    </span>
                  </button>
                )}
              </For>
            </div>
            <Button
              variant="ghost"
              disabled={props.disabled}
              onClick={() => props.onOpenChange(false)}
            >
              Cancel
            </Button>
          </Panel.Body>
        </Show>
      </Panel>
    </Dialog>
  );
}

/**
 * What picking iCloud shows while the server cannot connect it: the provider
 * joined to Quewd, what connecting will need, and no fields to fill in.
 */
function IcloudNotice(props: { onBack?: () => void; onClose: () => void }) {
  const requirementIcons: JSX.Element[] = [<MailIcon />, <KeyIcon />];
  return (
    <Panel.Body class="p-8 font-sans flex flex-col items-center">
      <div aria-hidden="true" class="flex items-center justify-center gap-2">
        <ProviderLogo provider="ICLOUD" size="hero" />
        <span class="flex items-center gap-1">
          <For each={[0, 1, 2]}>
            {() => <span class="size-1 rounded-full bg-accent opacity-45" />}
          </For>
        </span>
        <span
          class="flex size-14 shrink-0 items-center justify-center rounded-full text-white"
          style={{ background: 'var(--quewd-glass-blue-face)' }}
        >
          <QuewdMark class="size-7" />
        </span>
      </div>
      <Dialog.Description class="mt-6 text-center text-sm/5 text-ink-muted">
        Quewd can't connect iCloud Mail yet. Nothing is sent or saved from this
        screen. When it can, it will ask for:
      </Dialog.Description>
      <ul class="mt-6 grid w-full gap-4 rounded-2xl border border-edge p-4">
        <For each={ICLOUD_REQUIREMENTS}>
          {(requirement, index) => (
            <li class="flex items-center gap-3 text-sm text-ink">
              <span
                aria-hidden="true"
                class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-hover [&_svg]:size-4"
              >
                {requirementIcons[index()]}
              </span>
              <span class="min-w-0">{requirement}</span>
            </li>
          )}
        </For>
      </ul>
      <Button
        variant="primary"
        class="mt-6 h-12 w-full rounded-full text-base font-semibold"
        onClick={() => (props.onBack ?? props.onClose)()}
      >
        <Show when={props.onBack} fallback="Got it">
          Choose another provider
        </Show>
      </Button>
      <Show when={props.onBack}>
        <Button variant="ghost" class="mt-3" onClick={props.onClose}>
          Close
        </Button>
      </Show>
      <p class="mt-3 text-center text-xs/4 text-ink-muted">
        <a
          href={APPLE_ACCOUNT_URL}
          target="_blank"
          rel="noreferrer"
          class="underline"
        >
          App-specific passwords are made at Apple, under Sign-In and Security
        </a>
      </p>
    </Panel.Body>
  );
}

function IcloudNoticeDialog(props: ManagedDialogProps) {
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
        <IcloudNotice onClose={() => props.onOpenChange(false)} />
      </Panel>
    </Dialog>
  );
}

/** Opens the iCloud explanation on its own, for entry points that list providers themselves. */
export function openIcloudNotice() {
  return openDialog(IcloudNoticeDialog, {}, { key: 'icloud-notice' });
}

/**
 * Cancellation and owner disposal resolve without starting an OAuth attempt.
 * With Gmail the only provider on offer, there is nothing to choose.
 */
export async function selectEmailProvider(
  owner: Owner | null,
  purpose?: ConnectPurpose
): Promise<EmailProvider | undefined> {
  // Registered before the read: a caller gone by the time it answers must not
  // be sent to a consent screen.
  let disposed = false;
  if (owner)
    runWithOwner(owner, () =>
      onCleanup(() => {
        disposed = true;
      })
    );
  let outlookAvailable = false;
  try {
    outlookAvailable = (await fetchEmailConnectionProviders()).outlook;
  } catch {
    /* Gmail remains available when the availability read fails. */
  }
  if (disposed) return undefined;
  if (!outlookAvailable) return 'GMAIL';
  let selected: EmailProvider | undefined;
  const handle = openDialog(
    EmailProviderDialog,
    {
      outlookAvailable: true,
      purpose,
      onSelect: (provider) => {
        selected = provider;
        handle.close();
      },
    },
    { owner }
  );
  await handle.closed;
  return selected;
}
