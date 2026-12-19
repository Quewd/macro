import { toast } from '@core/component/Toast/Toast';
import { ConnectedAppIcon } from '@core/connectors/ConnectedAppIcon';
import { createConnectAction } from '@core/connectors/connect-action';
import { useUserId } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import {
  useRemoveConnectorMutation,
  useUpdateConnectorMutation,
} from '@queries/connectors';
import { Button, Dialog, Panel } from '@ui';
import { createSignal, type JSX } from 'solid-js';
import { match } from 'ts-pattern';
import { ConnectAction } from '../integration-ui';
import {
  type ConnectionMenuItem,
  ConnectionRowActions,
} from './connection-more';
import {
  type DisconnectConfirm,
  DisconnectConfirmDialog,
} from './disconnect-confirm';
import {
  IntegrationListRow,
  type IntegrationStatus,
} from './integrations-list';
import type { Leftover } from './model';
import { openInComposer } from './open-in-composer';

/** Apps read as agent tools; servers added by URL are custom. */
export function leftoverCategories(leftover: Leftover): string[] {
  return leftover.kind === 'server' ? ['Custom MCP'] : ['Agent tools'];
}

const AGENT_APP_DESCRIPTION =
  'Agents can use this app when you ask them to. Nothing is copied into Quewd.';

/** How a server added from a suggested plugin shows: as its vendor's row. */
export type LeftoverLook = {
  icon: JSX.Element;
  description: string;
  categories: string[];
};

export function LeftoverRow(props: {
  leftover: Leftover;
  /** The vendor's look, for a server added from a suggested plugin. */
  look?: LeftoverLook;
  /** Opens the row's own page (toggle, "..." menu and chevron appear). */
  onOpen?: () => void;
}) {
  const userId = useUserId();
  const [disconnect, setDisconnect] = createSignal<DisconnectConfirm | null>(
    null
  );
  const [renaming, setRenaming] = createSignal(false);
  const [nameDraft, setNameDraft] = createSignal('');
  const update = useUpdateConnectorMutation();
  const removal = useRemoveConnectorMutation();
  const { connect, busy: connectBusy } = createConnectAction({
    key: () => props.leftover.key,
    name: () => props.leftover.title,
  });

  const busy = () => update.isPending || removal.isPending || connectBusy();
  const failureNoun = () =>
    props.leftover.kind === 'server' ? 'server' : 'connector';

  const setEnabled = (enabled: boolean) =>
    update.mutate(
      { key: props.leftover.key, enabled },
      { onError: () => toast.failure(`Couldn’t update ${failureNoun()}`) }
    );

  const remove = (connected: boolean) =>
    removal.mutate(
      { key: props.leftover.key },
      {
        onError: () =>
          toast.failure(connected ? 'Couldn’t disconnect' : 'Couldn’t remove'),
      }
    );

  const startConnect = () => fireAndForget(connect(), 'connections-settings');

  const askRemove = (connected: boolean) =>
    setDisconnect({
      title: connected ? 'Disconnect from Quewd' : 'Remove',
      body: connected
        ? `Disconnect ${props.leftover.title}?`
        : `Remove ${props.leftover.title}?`,
      confirmLabel: connected ? 'Disconnect' : 'Remove',
      onConfirm: () => remove(connected),
    });

  const openRename = () => {
    setNameDraft(props.leftover.title);
    setRenaming(true);
  };

  const saveRename = () => {
    const name = nameDraft().trim();
    if (!name) return;
    update.mutate(
      { key: props.leftover.key, name },
      {
        onSuccess: () => setRenaming(false),
        onError: () => toast.failure('Couldn’t update server'),
      }
    );
  };

  const disconnectItem = (connected = true): ConnectionMenuItem => ({
    label: connected ? 'Disconnect' : 'Remove',
    onSelect: () => askRemove(connected),
    disabled: busy(),
    danger: true,
    icon: 'disconnect',
    separatorBefore: true,
  });

  const tryNowItem = (): ConnectionMenuItem => ({
    label: 'Try now',
    icon: 'external',
    onSelect: () => openInComposer(`Use ${props.leftover.title} to `, userId()),
  });

  const settingsItem = (): ConnectionMenuItem[] =>
    props.onOpen
      ? [{ label: 'Settings', icon: 'settings', onSelect: props.onOpen }]
      : [];

  // An added row reads like the reference: a switch, a "..." menu with
  // Try now, Settings and a red Disconnect, and a chevron to its page.
  const addedActions = (extra: ConnectionMenuItem[]): JSX.Element => (
    <ConnectionRowActions
      items={[tryNowItem(), ...settingsItem(), ...extra, disconnectItem()]}
    />
  );

  // Only a server added by URL is named by the user.
  const renameItem = (): ConnectionMenuItem => ({
    label: 'Rename',
    onSelect: openRename,
    disabled: busy(),
    icon: 'rename',
  });

  const reconnectItem = (): ConnectionMenuItem => ({
    label: 'Reconnect',
    icon: 'reconnect',
    onSelect: startConnect,
    disabled: busy(),
  });

  // A server added by URL can count as connected without a sign-in, so its
  // sign-in stays in reach in every state: on the row while it is not
  // connected, in the menu otherwise.
  // A server needs reauth when its grant is dead: a sign-in that never
  // finished, or an expired token with no refresh. Either way, sign in.
  const signInAction = () => (
    <ConnectAction
      label="Connect"
      ariaLabel={`Connect ${props.leftover.title}`}
      onClick={startConnect}
      loading={connectBusy()}
      disabled={busy()}
    />
  );

  const signInItem = (): ConnectionMenuItem => ({
    label: 'Sign in',
    icon: 'reconnect',
    onSelect: startConnect,
    disabled: busy(),
  });

  const serverActions = (): JSX.Element =>
    match(props.leftover.status)
      .with('not-connected', 'action-required', () => (
        <ConnectionRowActions
          primary={signInAction()}
          items={[
            renameItem(),
            // A server never signed in to holds nothing to disconnect.
            disconnectItem(props.leftover.status === 'action-required'),
          ]}
        />
      ))
      .with('connected', () => (
        <ConnectionRowActions
          items={[
            {
              label: 'Disable',
              onSelect: () => setEnabled(false),
              disabled: busy(),
              icon: 'disable',
            },
            renameItem(),
            signInItem(),
            disconnectItem(),
          ]}
        />
      ))
      .with('off', () => (
        <ConnectionRowActions
          primary={
            <ConnectAction
              label="Enable"
              variant="neutral"
              onClick={() => setEnabled(true)}
              disabled={busy()}
            />
          }
          items={[renameItem(), signInItem(), disconnectItem()]}
        />
      ))
      .exhaustive();

  const appActions = (): JSX.Element =>
    match(props.leftover.status)
      .with('not-connected', 'action-required', () => (
        <ConnectionRowActions
          primary={
            <ConnectAction
              label="Connect"
              onClick={startConnect}
              disabled={busy()}
            />
          }
          items={[disconnectItem()]}
        />
      ))
      .with('connected', () => (
        <ConnectionRowActions
          items={[
            {
              label: 'Disable',
              onSelect: () => setEnabled(false),
              disabled: busy(),
              icon: 'disable',
            },
            reconnectItem(),
            disconnectItem(),
          ]}
        />
      ))
      .with('off', () => (
        <ConnectionRowActions
          primary={
            <ConnectAction
              label="Enable"
              variant="neutral"
              onClick={() => setEnabled(true)}
              disabled={busy()}
            />
          }
          items={[reconnectItem(), disconnectItem()]}
        />
      ))
      .exhaustive();

  const isAdded = () =>
    props.leftover.status === 'connected' || props.leftover.status === 'off';

  const actions = (): JSX.Element => {
    if (props.onOpen && isAdded())
      return addedActions(
        props.leftover.kind === 'server'
          ? [renameItem(), signInItem()]
          : [reconnectItem()]
      );
    return props.leftover.kind === 'server' ? serverActions() : appActions();
  };

  const toggle = () =>
    props.onOpen && isAdded()
      ? {
          checked: props.leftover.status === 'connected',
          onChange: setEnabled,
          disabled: busy(),
        }
      : undefined;

  const status = (): IntegrationStatus =>
    match(props.leftover.status)
      .with('connected', () => 'connected' as const)
      .with('off', () => 'disconnected' as const)
      .with('action-required', 'not-connected', () => 'attention' as const)
      .exhaustive();

  const statusLabel = () =>
    match(props.leftover.status)
      .with('not-connected', () => 'Not connected')
      .with('action-required', () =>
        props.leftover.kind === 'server'
          ? 'Needs sign-in'
          : 'Reconnect required'
      )
      .otherwise(() => undefined);

  const row = (): JSX.Element =>
    match(props.leftover)
      .with({ kind: 'server' }, (item) => (
        <IntegrationListRow
          icon={props.look?.icon}
          name={item.title}
          kind="mcp"
          description={props.look?.description ?? item.subtitle}
          categories={props.look?.categories ?? leftoverCategories(item)}
          status={status()}
          statusLabel={statusLabel()}
          muted={status() === 'disconnected'}
          toggle={toggle()}
          onOpen={isAdded() ? props.onOpen : undefined}
        >
          {actions()}
        </IntegrationListRow>
      ))
      .with({ kind: 'app' }, (item) => (
        <IntegrationListRow
          icon={
            <ConnectedAppIcon
              appSlug={item.appSlug}
              monogramOf={item.title}
              class="size-5"
            />
          }
          name={item.title}
          kind="mcp"
          description={AGENT_APP_DESCRIPTION}
          categories={leftoverCategories(item)}
          status={status()}
          statusLabel={statusLabel()}
          muted={status() === 'disconnected'}
          toggle={toggle()}
          onOpen={isAdded() ? props.onOpen : undefined}
        >
          {actions()}
        </IntegrationListRow>
      ))
      .exhaustive();

  return (
    <>
      {row()}
      <DisconnectConfirmDialog
        request={disconnect()}
        onClose={() => setDisconnect(null)}
      />
      <Dialog
        open={renaming()}
        onOpenChange={(open) => !open && setRenaming(false)}
        position="center"
        visibleScrim
        class="w-100"
      >
        <Panel depth={2} class="rounded-xl">
          <Panel.Header class="px-6">
            <span class="text-ink text-sm font-semibold">Rename</span>
          </Panel.Header>
          <Panel.Body class="p-6 flex flex-col gap-5">
            <label class="flex flex-col gap-1.5">
              <span class="text-xs text-ink-muted">Name</span>
              <input
                type="text"
                class="settings-input w-full"
                value={nameDraft()}
                onInput={(e) => setNameDraft(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveRename();
                  if (e.key === 'Escape') setRenaming(false);
                }}
              />
            </label>
            <div class="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRenaming(false)}
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!nameDraft().trim() || update.isPending}
                onClick={saveRename}
              >
                {update.isPending ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </Panel.Body>
        </Panel>
      </Dialog>
    </>
  );
}
