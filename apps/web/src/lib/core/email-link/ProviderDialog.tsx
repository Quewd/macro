import { toast } from '@core/component/Toast/Toast';
import { openExternalUrl } from '@core/util/url';
import QuewdMark from '@icon/quewd-logo.svg';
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
  createSignal,
  createUniqueId,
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
  GMAIL_BY_INVITATION_MESSAGE,
  rowAction,
} from './connect-providers';
import { OutlookBetaBadge } from './OutlookBetaBadge';
import { ProviderLogo } from './ProviderLogo';

export type EmailProvider = 'GMAIL' | 'OUTLOOK' | 'ICLOUD';

/** What the person came to connect, named by the entry point they used. */
export type ConnectPurpose = 'email' | 'calendar';

/**
 * Shared provider choice for onboarding, empty states and additional inboxes.
 * Outlook appears only when the server offers it to this user. Opened from a
 * calendar entry point it is titled for the calendar; the body still says the
 * email comes with it. iCloud selects only when the server offers it;
 * otherwise it opens an explanation and never calls `onSelect`.
 */
export function EmailProviderDialog(
  props: ManagedDialogProps & {
    onSelect: (provider: EmailProvider) => void;
    disabled?: boolean;
    gmailAvailable: boolean;
    outlookAvailable: boolean;
    icloudAvailable?: boolean;
    purpose?: ConnectPurpose;
  }
) {
  const [showingIcloud, setShowingIcloud] = createSignal(false);
  const rowId = createUniqueId();
  let icloudRow: HTMLButtonElement | undefined;
  let noticeAction: HTMLButtonElement | undefined;
  // Each view replaces the other, so focus is handed to the new view's control.
  const choose = (row: ConnectProviderRow) => {
    if (
      rowAction(row.id, { icloudAvailable: props.icloudAvailable }) === 'select'
    )
      return props.onSelect(row.id);
    setShowingIcloud(true);
    queueMicrotask(() => noticeAction?.focus());
  };
  const backToProviders = () => {
    setShowingIcloud(false);
    queueMicrotask(() => icloudRow?.focus());
  };
  const setOpen = (open: boolean) => {
    if (!open) setShowingIcloud(false);
    props.onOpenChange(open);
  };
  return (
    <Dialog
      open={props.open}
      onOpenChange={setOpen}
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
              actionRef={(el) => {
                noticeAction = el;
              }}
              onBack={backToProviders}
              onClose={() => setOpen(false)}
            />
          }
        >
          <Panel.Body class="p-6 font-sans flex flex-col gap-3">
            <Dialog.Description class="text-ink-muted text-sm/tight">
              Quewd connects an account's email and calendar together, so keep
              the email permissions checked on the provider's screen.
            </Dialog.Description>
            <div class="flex flex-col">
              <For
                each={connectProviderRows({
                  gmailAvailable: props.gmailAvailable,
                  outlookAvailable: props.outlookAvailable,
                  icloudAvailable: props.icloudAvailable,
                })}
              >
                {(row, index) => (
                  <button
                    type="button"
                    ref={(el) => {
                      if (row.id === 'ICLOUD') icloudRow = el;
                    }}
                    aria-labelledby={`${rowId}-${row.id}-name`}
                    aria-describedby={`${rowId}-${row.id}-detail`}
                    disabled={props.disabled}
                    onClick={() => choose(row)}
                    data-press-surface
                    class="group flex min-h-16 touch:min-h-14 w-full items-center gap-3 rounded-lg py-3 touch:py-2 text-left outline-hidden disabled:opacity-50 keyboard:focus-visible:ring-2 keyboard:focus-visible:ring-accent"
                    classList={{ 'border-t border-edge': index() > 0 }}
                  >
                    <ProviderLogo provider={row.id} />
                    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span class="flex min-w-0 items-center gap-2 text-sm font-medium text-ink">
                        <span id={`${rowId}-${row.id}-name`} class="truncate">
                          {row.name}
                        </span>
                        <Show when={row.beta}>
                          <span class="shrink-0">
                            <OutlookBetaBadge />
                          </span>
                        </Show>
                      </span>
                      <span
                        id={`${rowId}-${row.id}-detail`}
                        class="text-xs text-ink-muted"
                      >
                        <Show when={row.beta}>
                          <span class="sr-only">Beta. </span>
                        </Show>
                        {row.detail}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      class="flex size-8 shrink-0 items-center justify-center rounded-full border border-edge text-ink not-touch:group-hover:bg-hover [&_svg]:size-4"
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
              onClick={() => setOpen(false)}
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
function IcloudNotice(props: {
  onBack?: () => void;
  onClose: () => void;
  actionRef?: (el: HTMLButtonElement) => void;
}) {
  return (
    <Panel.Body class="p-8 font-sans flex flex-col items-center gap-6">
      <div aria-hidden="true" class="flex items-center justify-center gap-2">
        <ProviderLogo provider="ICLOUD" size="hero" />
        <span class="flex items-center gap-1">
          <For each={[0, 1, 2]}>
            {() => <span class="size-1 rounded-full bg-accent opacity-45" />}
          </For>
        </span>
        <span
          class="flex size-14 shrink-0 items-center justify-center rounded-full"
          style={{
            background: 'var(--quewd-glass-blue-face)',
            color: 'var(--quewd-ink-on-glass)',
          }}
        >
          <QuewdMark class="size-7" />
        </span>
      </div>
      <Dialog.Description class="text-center text-sm/5 text-ink-muted">
        Quewd can't connect iCloud Mail yet. Nothing is sent or saved from this
        screen. When it can, it will ask for:
      </Dialog.Description>
      <ul class="grid w-full gap-4 rounded-2xl border border-edge p-4">
        <li class="flex items-center gap-3 text-sm text-ink">
          <RequirementIcon>
            <MailIcon />
          </RequirementIcon>
          <span class="min-w-0">Your iCloud Mail address</span>
        </li>
        <li class="flex items-center gap-3 text-sm text-ink">
          <RequirementIcon>
            <KeyIcon />
          </RequirementIcon>
          <span class="min-w-0">
            An app-specific password from Apple, never your Apple Account
            password
          </span>
        </li>
      </ul>
      <div class="flex w-full flex-col items-center gap-3">
        <Button
          ref={props.actionRef}
          variant="primary"
          size="xl"
          fullWidth
          class="rounded-full"
          onClick={() => (props.onBack ?? props.onClose)()}
        >
          <Show when={props.onBack} fallback="Got it">
            Choose another provider
          </Show>
        </Button>
        <Show when={props.onBack}>
          <Button variant="ghost" onClick={props.onClose}>
            Close
          </Button>
        </Show>
        <Button
          variant="link"
          size="sm"
          onClick={() => openExternalUrl(APPLE_ACCOUNT_URL)}
        >
          Make an app-specific password at Apple
        </Button>
      </div>
    </Panel.Body>
  );
}

function RequirementIcon(props: { children: JSX.Element }) {
  return (
    <span
      aria-hidden="true"
      class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-hover [&_svg]:size-4"
    >
      {props.children}
    </span>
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
export function openIcloudNotice(owner: Owner | null) {
  return openDialog(IcloudNoticeDialog, {}, { key: 'icloud-notice', owner });
}

/**
 * Cancellation and owner disposal resolve without starting an OAuth attempt.
 * With Gmail the only provider on offer, there is nothing to choose. Gmail is
 * offered only when the server says this user may connect it.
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
  let gmailAvailable = false;
  let outlookAvailable = false;
  let icloudAvailable = false;
  try {
    const providers = await fetchEmailConnectionProviders();
    gmailAvailable = providers.gmail === true;
    outlookAvailable = providers.outlook;
    // iCloud connects mail only so far: a calendar entry point explains it.
    icloudAvailable = providers.icloud === true && purpose !== 'calendar';
  } catch {
    /* Offer nothing the server has not confirmed. */
  }
  if (disposed) return undefined;
  if (!outlookAvailable && !icloudAvailable) {
    if (gmailAvailable) return 'GMAIL';
    toast.failure(GMAIL_BY_INVITATION_MESSAGE);
    return undefined;
  }
  let selected: EmailProvider | undefined;
  const handle = openDialog(
    EmailProviderDialog,
    {
      gmailAvailable,
      outlookAvailable,
      icloudAvailable,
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
