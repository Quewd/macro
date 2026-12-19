import { toast } from '@core/component/Toast/Toast';
import { ConnectedAppIcon } from '@core/connectors/ConnectedAppIcon';
import { createConnectAction } from '@core/connectors/connect-action';
import { fireAndForget } from '@core/util/fireAndForget';
import PlusIcon from '@icon/system/regular/plus.svg';
import { useRemoveConnectorMutation } from '@queries/connectors';
import { Button } from '@ui';
import { createSignal, type JSX, Show } from 'solid-js';
import { SettingsPage } from '../primitives';
import { ConnectionMore } from './connection-more';
import {
  type DisconnectConfirm,
  DisconnectConfirmDialog,
} from './disconnect-confirm';
import { LogoTile } from './logo-tile';
import type { Leftover } from './model';

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join('') || '?'
  );
}

/**
 * One added integration on its own page: what it is, the account it is
 * connected with (and a way to add another), and Uninstall.
 */
export function PluginDetailPage(props: {
  leftover: Leftover;
  icon?: JSX.Element;
  description: string;
  onBack: () => void;
}) {
  const [confirm, setConfirm] = createSignal<DisconnectConfirm | null>(null);
  const [details, setDetails] = createSignal(false);
  const removal = useRemoveConnectorMutation();
  const { connect, busy } = createConnectAction({
    key: () => props.leftover.key,
    name: () => props.leftover.title,
  });
  const startConnect = () => fireAndForget(connect(), 'plugin-detail');

  const uninstall = () =>
    setConfirm({
      title: 'Uninstall',
      body: `Uninstall ${props.leftover.title}? Agents can no longer use it.`,
      confirmLabel: 'Uninstall',
      onConfirm: () =>
        removal.mutate(
          { key: props.leftover.key },
          {
            onSuccess: props.onBack,
            onError: () => toast.failure('Couldn’t uninstall'),
          }
        ),
    });

  // A catalog app shows its mark; a server with no vendor look gets the tile's
  // own monogram.
  const appIcon = () => {
    const leftover = props.leftover;
    if (leftover.kind !== 'app') return undefined;
    return (
      <ConnectedAppIcon
        appSlug={leftover.appSlug}
        monogramOf={leftover.title}
        class="size-7"
      />
    );
  };

  const connected = () => props.leftover.status === 'connected';
  // The connection holds no account name, so a server shows its host and an
  // app its own name rather than an invented account.
  const accountLabel = () => {
    if (props.leftover.kind !== 'server') return props.leftover.title;
    try {
      return new URL(props.leftover.subtitle).host;
    } catch {
      return props.leftover.title;
    }
  };

  return (
    <SettingsPage
      title="Plugin settings"
      showTitleInSheet
      onBack={props.onBack}
      backLabel="Integrations"
      contentClass="max-w-[820px]"
    >
      <div class="flex flex-col gap-8">
        <header class="flex flex-wrap items-center gap-4">
          <LogoTile name={props.leftover.title} class="size-14 rounded-2xl">
            {props.icon ?? appIcon()}
          </LogoTile>
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 class="truncate text-lg font-semibold text-ink">
              {props.leftover.title}
            </h2>
            <p class="text-[13px] text-ink-extra-muted">{props.description}</p>
          </div>
          <div class="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              aria-expanded={details()}
              onClick={() => setDetails((open) => !open)}
            >
              View details
            </Button>
            <Button
              variant="secondary"
              size="md"
              class="border-failure text-failure"
              disabled={removal.isPending}
              onClick={uninstall}
            >
              Uninstall
            </Button>
          </div>
        </header>

        <Show when={details()}>
          <dl
            aria-label="Details"
            class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-xl bg-ink/4 p-4 text-sm"
          >
            <dt class="text-ink-muted">Type</dt>
            <dd class="text-ink">
              {props.leftover.kind === 'server' ? 'MCP server' : 'App'}
            </dd>
            <dt class="text-ink-muted">Status</dt>
            <dd class="text-ink">{connected() ? 'Connected' : 'Off'}</dd>
            <Show when={props.leftover.kind === 'server'}>
              <dt class="text-ink-muted">Address</dt>
              <dd class="ph-no-capture min-w-0 truncate text-ink">
                {props.leftover.kind === 'server'
                  ? props.leftover.subtitle
                  : ''}
              </dd>
            </Show>
          </dl>
        </Show>

        <section aria-label="Connected account" class="flex flex-col">
          <h3 class="pb-2 text-[13px] font-medium text-ink-muted">
            Connected account
          </h3>
          <div class="flex min-h-[60px] items-center gap-3 border-b border-ink/6 py-3">
            <span
              aria-hidden="true"
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[13px] font-semibold text-accent"
            >
              {initialsOf(props.leftover.title)}
            </span>
            <span class="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
              {accountLabel()}
            </span>
            <span class="text-[13px] text-ink-extra-muted">
              {connected() ? 'Connected' : 'Off'}
            </span>
            <ConnectionMore
              items={[
                {
                  label: 'Reconnect',
                  icon: 'reconnect',
                  onSelect: startConnect,
                  disabled: busy(),
                },
                {
                  label: 'Disconnect',
                  icon: 'disconnect',
                  danger: true,
                  separatorBefore: true,
                  onSelect: uninstall,
                },
              ]}
            />
          </div>
          <button
            type="button"
            class="flex min-h-[52px] items-center gap-3 py-3 text-left text-sm font-medium text-ink outline-none not-touch:hover:bg-list-hover/40 focus-visible:bg-list-hover/40 disabled:opacity-50"
            disabled={busy()}
            onClick={startConnect}
          >
            <PlusIcon class="size-4 text-ink-muted" />
            Reconnect
          </button>
        </section>
      </div>
      <DisconnectConfirmDialog
        request={confirm()}
        onClose={() => setConfirm(null)}
      />
    </SettingsPage>
  );
}
