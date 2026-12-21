import { SlackImport } from '@app/features/slack-import/slack-import';
import { toast } from '@core/component/Toast/Toast';
import { ConnectorIcon } from '@core/connectors/ConnectorIcon';
import { createConnectAction } from '@core/connectors/connect-action';
import { importsReachable } from '@core/connectors/quewd-apps';
import { ENABLE_EMAIL } from '@core/constant/featureFlags';
import { useEmailLinks } from '@core/email-link';
import { OutlookBetaBadge } from '@core/email-link/OutlookBetaBadge';
import { fireAndForget } from '@core/util/fireAndForget';
import { openExternalUrl } from '@core/util/url';
import ClaudeIcon from '@icon/claude-color.svg';
import GmailIcon from '@icon/gmail-color.svg';
import OutlookIcon from '@icon/outlook-color.svg';
import QuewdLogo from '@icon/quewd-logo.svg';
import {
  useGmailAvailable,
  useOutlookAvailable,
} from '@queries/auth/outlook-link';
import {
  GITHUB_CONNECTOR_KEY,
  useConnectors,
  useRemoveConnectorMutation,
  useUpdateConnectorMutation,
} from '@queries/connectors';
import { useConnectorAvailability } from '@queries/connectors/availability';
import { useHarnessesQuery } from '@queries/harnesses/harnesses';
import { useUserTeamsQuery } from '@queries/team/teams';
import type { Team as TeamSummary } from '@service-auth/generated/schemas/team';
import type { Link as EmailLink } from '@service-email/generated/schemas/link';
import { SyncStatus } from '@service-email/generated/schemas/syncStatus';
import { type Accessor, Match, Show, Switch } from 'solid-js';
import { match } from 'ts-pattern';
import {
  GRANOLA_APP_SLUG,
  GRANOLA_ICON_URL,
} from '../../granola-connect/core/granola';
import { createGranolaConnection } from '../../granola-connect/primitives/create-granola-connection';
import { useConnectInbox } from '../Email';
import { GITHUB_APP_INSTALL_URL, useGithubAccountLink } from '../GitHub';
import { ConnectAction } from '../integration-ui';
import { useTeamViewer } from '../Team';
import { ConnectionRowActions } from './connection-more';
import { ImportAction } from './import-action';
import type { IntegrationItem, IntegrationStatus } from './integrations-list';
import {
  type Capability,
  type CapabilityStatus,
  type ConnectionsModel,
  CURATED_AI,
  type CuratedAiProvider,
  capabilityFor,
  mayHoldGithub,
} from './model';
import { providerIcon } from './provider-meta';
import { localAgentsState } from './readiness';
import { useConnectionsView } from './view-state';

export type IntegrationItemHosts = {
  onOpenEmailSettings: () => void;
  /** Opens the MCP server page; left out for accounts without developer settings. */
  onOpenQuewdMcp?: () => void;
  /** Absent when the Runtimes page is unavailable. */
  onOpenLocalAgents?: () => void;
};

function integrationStatus(status: CapabilityStatus): IntegrationStatus {
  return match(status)
    .with('connected', () => 'connected' as const)
    .with('off', () => 'disconnected' as const)
    .with('action-required', () => 'attention' as const)
    .with('not-connected', () => 'available' as const)
    .exhaustive();
}

type UpdateMutation = ReturnType<typeof useUpdateConnectorMutation>;

/** A switch for a held connection: off pauses it without losing the link. */
function heldToggle(
  capability: Capability | undefined,
  update: UpdateMutation
): IntegrationItem['toggle'] {
  if (!capability) return undefined;
  if (capability.status !== 'connected' && capability.status !== 'off')
    return undefined;
  return {
    checked: capability.status === 'connected',
    disabled: update.isPending,
    onChange: (enabled) =>
      update.mutate(
        { key: capability.key, enabled },
        { onError: () => toast.failure(`Couldn’t update ${capability.title}`) }
      ),
  };
}

/** The row's own page, once the connection exists. */
function heldOpen(
  capability: Capability | undefined,
  open: () => void
): (() => void) | undefined {
  return capability &&
    (capability.status === 'connected' || capability.status === 'off')
    ? open
    : undefined;
}

function agentToolStatus(
  model: Accessor<ConnectionsModel>,
  provider: CuratedAiProvider
): IntegrationStatus {
  return integrationStatus(
    capabilityFor(model(), provider)?.status ?? 'not-connected'
  );
}

function emailItem(
  provider: EmailLink['provider'],
  links: Accessor<EmailLink[]>,
  actions: IntegrationItem['Actions'],
  onOpen: () => void
): IntegrationItem {
  const outlook = provider === 'OUTLOOK';
  return {
    id: outlook ? 'outlook' : 'gmail',
    name: outlook ? 'Outlook' : 'Gmail',
    badge: outlook ? <OutlookBetaBadge /> : undefined,
    kind: 'native',
    icon: outlook ? <OutlookIcon /> : <GmailIcon />,
    get description() {
      if (links().length > 0)
        return links()
          .map((link) => link.email_address)
          .join(', ');
      return outlook
        ? 'Sync Outlook.com or Microsoft 365 inboxes into Email and Calendar.'
        : 'Sync Gmail or Google Workspace inboxes into Email and Calendar.';
    },
    categories: ['Email', 'Calendar'],
    get status() {
      if (
        links().some(
          (link) =>
            link.needs_reauth ||
            link.sync_status === SyncStatus.MAILBOX_UNAVAILABLE
        )
      )
        return 'attention';
      return links().length > 0 ? 'connected' : 'available';
    },
    get statusLabel() {
      return links().length > 1 ? `${links().length} accounts` : undefined;
    },
    get onOpen() {
      return links().length > 0 ? onOpen : undefined;
    },
    Actions: actions,
  };
}

/**
 * Gmail and Outlook, one row per provider; accounts are managed in Email
 * settings. Outlook shows when the server offers it to this user, or to manage
 * Outlook inboxes already connected.
 */
export function useEmailItems(
  hosts: IntegrationItemHosts
): Accessor<IntegrationItem[]> {
  const { query } = useEmailLinks();
  const connectInbox = useConnectInbox();
  const outlookOffered = useOutlookAvailable();
  const gmailOffered = useGmailAvailable();
  const links = () => (query.isSuccess ? query.data.links : []);
  const linksFor = (provider: EmailLink['provider']) =>
    links().filter((link) =>
      provider === 'OUTLOOK'
        ? link.provider === 'OUTLOOK'
        : link.provider !== 'OUTLOOK'
    );
  const actionsFor = (provider: EmailLink['provider']) => () => (
    <>
      <Show when={provider === 'OUTLOOK' ? outlookOffered() : gmailOffered()}>
        <ConnectAction
          label={linksFor(provider).length > 0 ? 'Add account' : 'Connect'}
          ariaLabel={
            provider === 'OUTLOOK'
              ? 'Connect an Outlook account'
              : 'Connect a Google Workspace account'
          }
          onClick={() => connectInbox(provider)}
        />
      </Show>
      <Show when={linksFor(provider).length > 0}>
        <ConnectAction
          label="Manage"
          variant="neutral"
          onClick={hosts.onOpenEmailSettings}
        />
      </Show>
    </>
  );
  if (!ENABLE_EMAIL) return () => [];
  const gmail = emailItem(
    'GMAIL',
    () => linksFor('GMAIL'),
    actionsFor('GMAIL'),
    hosts.onOpenEmailSettings
  );
  const outlook = emailItem(
    'OUTLOOK',
    () => linksFor('OUTLOOK'),
    actionsFor('OUTLOOK'),
    hosts.onOpenEmailSettings
  );
  // Each provider shows when the server offers it, or to manage its inboxes.
  return () => [
    ...(gmailOffered() || linksFor('GMAIL').length > 0 ? [gmail] : []),
    ...(outlookOffered() || linksFor('OUTLOOK').length > 0 ? [outlook] : []),
  ];
}

/**
 * One GitHub row for the account link (pull requests, reviews, repositories)
 * and the agent tools, which are managed from its menu. Whether GitHub is
 * connected is the connectors list's answer: for someone on Quewd Connect a
 * linked account does not count. The link supplies only the username and
 * the GitHub App setup.
 */
export function useGithubItem(
  model: Accessor<ConnectionsModel>
): IntegrationItem {
  const capability = () => capabilityFor(model(), 'github');
  const connectors = useConnectors();
  const link = useGithubAccountLink(() =>
    mayHoldGithub(capability()?.status, connectors.error())
  );
  const view = useConnectionsView();
  const remove = useRemoveConnectorMutation();
  const update = useUpdateConnectorMutation();
  const status = () => agentToolStatus(model, 'github');
  const { connect, busy } = createConnectAction({
    key: () => GITHUB_CONNECTOR_KEY,
    name: () => 'GitHub',
  });
  const startConnect = () => fireAndForget(connect(), 'github-settings');
  const disconnect = () =>
    remove.mutate(
      { key: GITHUB_CONNECTOR_KEY },
      { onError: () => toast.failure('Couldn’t disconnect GitHub') }
    );

  function Actions() {
    return (
      <Switch
        fallback={
          <ConnectAction
            label="Connect"
            ariaLabel="Connect GitHub"
            onClick={startConnect}
            loading={busy()}
          />
        }
      >
        <Match
          when={
            capability()?.status === 'connected' ||
            capability()?.status === 'off'
          }
        >
          <ConnectionRowActions
            items={[
              ...(link.linked()
                ? [
                    {
                      label: 'Configure GitHub App',
                      icon: 'external' as const,
                      onSelect: () => openExternalUrl(GITHUB_APP_INSTALL_URL),
                    },
                  ]
                : []),
              {
                label: 'Agent tools',
                icon: 'settings',
                onSelect: () => view.openProvider('github'),
              },
              {
                label: 'Disconnect',
                icon: 'disconnect',
                danger: true,
                disabled: remove.isPending,
                onSelect: disconnect,
              },
            ]}
          />
        </Match>
        <Match when={capability()?.status === 'action-required'}>
          {/* Disconnect stays here: reconnecting as a different GitHub
              account is refused until the dead link is removed. */}
          <ConnectionRowActions
            primary={
              <ConnectAction
                label="Reconnect"
                ariaLabel="Reconnect GitHub"
                onClick={startConnect}
                loading={busy()}
              />
            }
            items={[
              {
                label: 'Disconnect',
                icon: 'disconnect',
                danger: true,
                disabled: remove.isPending,
                onSelect: disconnect,
              },
            ]}
          />
        </Match>
      </Switch>
    );
  }

  return {
    id: 'github',
    name: 'GitHub',
    kind: 'native',
    icon: providerIcon('github'),
    get description() {
      const summary =
        'Pull request reviews and status in Quewd, and repository access for agents.';
      const username = link.username();
      return username ? `@${username} · ${summary}` : summary;
    },
    categories: ['Code', 'Agent tools'],
    get status() {
      return status();
    },
    get statusLabel() {
      return capability()?.status === 'action-required'
        ? 'Reconnect required'
        : undefined;
    },
    get toggle() {
      return heldToggle(capability(), update);
    },
    get onOpen() {
      return heldOpen(capability(), () => view.openProvider('github'));
    },
    Actions,
  };
}

/**
 * Slack export import for team admins, else the agent-led channel import
 * when it is `offered`.
 */
function SlackImportAction(props: { offered: boolean }) {
  const teams = useUserTeamsQuery();
  const team = () => (teams.isSuccess ? teams.data[0] : undefined);
  return (
    <Show
      when={team()}
      keyed
      fallback={<OfferedSlackImport offered={props.offered} />}
    >
      {(found) => <TeamSlackImport team={found} offered={props.offered} />}
    </Show>
  );
}

function OfferedSlackImport(props: { offered: boolean }) {
  return (
    <Show when={props.offered}>
      <ImportAction appSlug="slack" name="Slack" />
    </Show>
  );
}

function TeamSlackImport(props: { team: TeamSummary; offered: boolean }) {
  const { isAdminOrOwner } = useTeamViewer(() => props.team);
  return (
    <Show
      when={isAdminOrOwner()}
      fallback={<OfferedSlackImport offered={props.offered} />}
    >
      <SlackImport
        teamId={props.team.id}
        isAdmin
        trigger={(onOpen) => (
          <ConnectAction
            label="Import"
            variant="neutral"
            ariaLabel="Import from Slack"
            onClick={() => {
              const active = document.activeElement;
              if (active instanceof HTMLButtonElement) onOpen(active);
            }}
          />
        )}
      />
    </Show>
  );
}

const AGENT_PROVIDER_CATEGORIES: Record<CuratedAiProvider, string[]> = {
  github: ['Code', 'Agent tools'],
  linear: ['Tasks', 'Agent tools'],
  notion: ['Docs', 'Agent tools'],
  slack: ['Chat', 'Agent tools'],
};

/** Slack, Linear and Notion: agent tools with Quewd's importer beside them. */
export function useAgentProviderItem(
  model: Accessor<ConnectionsModel>,
  provider: Exclude<CuratedAiProvider, 'github'>
): IntegrationItem {
  const view = useConnectionsView();
  const name = CURATED_AI[provider].title;
  const update = useUpdateConnectorMutation();
  const status = () => agentToolStatus(model, provider);
  const availability = useConnectorAvailability();
  const importAvailable = () =>
    capabilityFor(model(), provider)?.importAvailable ?? false;
  // Before connecting, Import connects first; after, the connection must
  // provide what the import reads. Without Pipedream the app connects for
  // its tools only, so there is no import to offer.
  const importOffered = () =>
    (status() === 'available' && importsReachable(availability())) ||
    importAvailable();

  function Actions() {
    return (
      <>
        <Show
          when={provider === 'slack'}
          fallback={
            <Show when={importOffered()}>
              <ImportAction appSlug={provider} name={name} />
            </Show>
          }
        >
          <SlackImportAction offered={importOffered()} />
        </Show>
        <ConnectAction
          label={status() === 'available' ? 'Connect' : 'Manage'}
          variant={status() === 'available' ? 'connect' : 'neutral'}
          ariaLabel={`${status() === 'available' ? 'Connect' : 'Manage'} ${name}`}
          onClick={() => view.openProvider(provider)}
        />
      </>
    );
  }

  return {
    id: provider,
    name,
    kind: 'mcp',
    icon: providerIcon(provider),
    description: CURATED_AI[provider].outcome,
    categories: AGENT_PROVIDER_CATEGORIES[provider],
    get status() {
      return status();
    },
    get statusLabel() {
      return status() === 'connected' &&
        provider !== 'slack' &&
        !importAvailable() &&
        !importsReachable(availability())
        ? 'Connected · Tools only, no import'
        : undefined;
    },
    get toggle() {
      return heldToggle(capabilityFor(model(), provider), update);
    },
    get onOpen() {
      return heldOpen(capabilityFor(model(), provider), () =>
        view.openProvider(provider)
      );
    },
    Actions,
  };
}

export function useGranolaItem(): IntegrationItem {
  const granola = createGranolaConnection();

  function Actions() {
    return (
      <Switch>
        <Match when={granola.status() === 'connected'}>
          <ConnectAction
            label="Disconnect"
            variant="danger"
            onClick={() =>
              fireAndForget(granola.disconnect(), 'granola-settings')
            }
            disabled={granola.disconnecting()}
          />
        </Match>
        <Match when={granola.status() === 'disabled'}>
          <ConnectAction
            label="Resume"
            onClick={() => fireAndForget(granola.connect(), 'granola-settings')}
            loading={granola.connecting()}
          />
        </Match>
        <Match
          when={
            granola.status() === 'available' ||
            granola.status() === 'needs-reauth'
          }
        >
          <ConnectAction
            label="Connect"
            ariaLabel="Connect Granola"
            onClick={() => fireAndForget(granola.connect(), 'granola-settings')}
            loading={granola.connecting()}
          />
        </Match>
      </Switch>
    );
  }

  return {
    id: 'granola',
    name: 'Granola',
    kind: 'native',
    icon: (
      <ConnectorIcon
        appSlug={GRANOLA_APP_SLUG}
        iconUrl={GRANOLA_ICON_URL}
        monogramOf="Granola"
        class="size-5"
      />
    ),
    description:
      'Import Granola meetings into Quewd so agents and your team can use the transcripts.',
    categories: ['Meetings'],
    get status(): IntegrationStatus {
      const status = granola.status();
      if (status === 'connected') return 'connected';
      if (status === 'disabled') return 'disconnected';
      if (status === 'needs-reauth') return 'attention';
      return 'available';
    },
    get statusLabel() {
      return match(granola.status())
        .with('disabled', () => 'Paused')
        .with('needs-reauth', () => 'Reconnect required')
        .with('connected', () =>
          granola.syncs() ? undefined : "Connected · Meetings don't sync"
        )
        .otherwise(() => undefined);
    },
    Actions,
  };
}

/**
 * Two different things: the Quewd MCP server lets outside apps (Claude Code,
 * Codex, ChatGPT) use Quewd; pairing runs Claude Code or Codex sessions on
 * the user's own computer inside Quewd. Pairing shows Connected when one of
 * the user's paired computers is online.
 */
export function useAiAppItems(hosts: IntegrationItemHosts): IntegrationItem[] {
  const items: IntegrationItem[] = [];
  const openMcp = hosts.onOpenQuewdMcp;
  if (openMcp) {
    items.push({
      id: 'macro-mcp',
      name: 'Quewd MCP server',
      kind: 'mcp',
      icon: <QuewdLogo class="text-accent" />,
      description:
        'Optional. Lets Claude Code, Codex or ChatGPT use your Quewd work from inside those apps.',
      categories: ['AI apps'],
      status: 'available',
      statusLabel: 'Optional',
      Actions: () => (
        <ConnectAction
          label="Set up"
          variant="neutral"
          ariaLabel="Set up Quewd in AI apps"
          onClick={openMcp}
        />
      ),
    });
  }
  const openLocal = hosts.onOpenLocalAgents;
  if (!openLocal) return items;
  const harnesses = useHarnessesQuery();
  const state = () =>
    localAgentsState(harnesses.isSuccess ? harnesses.data : undefined);
  items.unshift({
    id: 'local-agents',
    name: 'Coding agents on your computer (Claude Code, Codex and more)',
    kind: 'native',
    icon: <ClaudeIcon />,
    get description() {
      const paired = state().paired;
      if (paired.length > 0) return `Paired: ${paired.join(', ')}`;
      return 'Pair your computer so Quewd chats run on Claude Code, Codex or another coding agent there, each session streamed into Quewd.';
    },
    categories: ['AI apps'],
    get status() {
      return state().status;
    },
    get statusLabel() {
      return state().statusLabel;
    },
    Actions: () => (
      <ConnectAction
        label={state().status === 'available' ? 'Set up' : 'Manage'}
        variant="neutral"
        ariaLabel="Set up local agents"
        onClick={openLocal}
      />
    ),
  });
  return items;
}
