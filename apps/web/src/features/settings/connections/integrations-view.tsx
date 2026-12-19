import { SearchBar } from '@app/components/view-shell';
import { toast } from '@core/component/Toast/Toast';
import {
  clearPendingConnectApp,
  pendingConnectApp,
} from '@core/connectors/pendingConnect';
import { isNativeStore } from '@core/mobile/isNativeStore';
import { fireAndForget } from '@core/util/fireAndForget';
import PlusIcon from '@icon/system/regular/plus.svg';
import {
  appConnectorKey,
  connectConnector,
  createConnectorCatalogSearch,
  GITHUB_CONNECTOR_KEY,
  readConnectors,
  useIntegrationGate,
} from '@queries/connectors';
import { makeEventListener } from '@solid-primitives/event-listener';
import { Button } from '@ui';
import { ResultAsync } from 'neverthrow';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  Show,
  Suspense,
} from 'solid-js';
import { SettingsPage } from '../primitives';
import { AddCustomMcpDialog } from './add-custom-mcp-dialog';
import {
  ADD_PLUGIN_DESCRIPTION,
  ADD_PLUGIN_LABEL,
  useAddPlugin,
} from './add-plugin';
import { AiProviderPage } from './ai-provider';
import { CatalogRows } from './catalog-rows';
import {
  type IntegrationItemHosts,
  useAgentProviderItem,
  useAiAppItems,
  useEmailItems,
  useGithubItem,
  useGranolaItem,
} from './integration-items';
import {
  gateIntegration,
  type IntegrationItem,
  IntegrationItemRow,
  IntegrationsTable,
  matchesIntegration,
} from './integrations-list';
import {
  type LeftoverLook,
  LeftoverRow,
  leftoverCategories,
} from './leftover-row';
import {
  type ConnectionsModel,
  capabilityFor,
  type Leftover,
  type ProviderId,
} from './model';
import { addPluginItem, pluginItem } from './plugin-rows';
import { CATALOG_HIDDEN_SLUGS, OWN_ROW_APPS } from './provider-meta';
import { SlackChannelImportFlow } from './slack-channel-import/SlackChannelImportFlow';
import {
  isPluginServer,
  SUGGESTED_PLUGINS,
  suggestedPlugin,
} from './suggested-plugins';
import { useConnectionsModel } from './use-connections-model';
import {
  ConnectionsViewProvider,
  createConnectionsViewState,
  useConnectionsView,
} from './view-state';

type IntegrationsViewProps = IntegrationItemHosts & {
  initialProvider?: ProviderId;
};

export function IntegrationsView(props: IntegrationsViewProps) {
  const view = createConnectionsViewState({ provider: props.initialProvider });
  return (
    <ConnectionsViewProvider value={view}>
      <ConnectionsContent {...props} />
    </ConnectionsViewProvider>
  );
}

/**
 * Whether GitHub is connected or only switched off, by the server's answer;
 * unknown reads as not connected.
 */
async function githubAlreadyHeld(): Promise<boolean> {
  const connectors = await ResultAsync.fromPromise(readConnectors(), () => ({
    kind: 'connectors-unavailable' as const,
  }));
  return (
    connectors.isOk() &&
    connectors.value.some(
      (connector) =>
        connector.key === GITHUB_CONNECTOR_KEY &&
        (connector.status === 'connected' || connector.status === 'disabled')
    )
  );
}

function ConnectionsContent(props: IntegrationsViewProps) {
  const { model, ready, error, retry } = useConnectionsModel();
  // A consent finished in the system browser leaves the page visible, so the
  // queries' visibility-based focus refetch never fires on return.
  makeEventListener(window, 'focus', retry);
  const view = useConnectionsView();
  const [importSlackChannels, setImportSlackChannels] = createSignal(false);
  // External entry points request a connector or the complete channel import flow.
  createEffect(
    on(pendingConnectApp, (requested) => {
      if (!requested) return;
      clearPendingConnectApp();
      if (requested.intent === 'import-slack-channels') {
        setImportSlackChannels(true);
        return;
      }
      fireAndForget(
        connectRequestedApp(requested.appSlug),
        'connections-settings'
      );
    })
  );
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  async function connectRequestedApp(appSlug: string) {
    try {
      const key = appConnectorKey(appSlug);
      // A request to connect a GitHub that is already held means its agent
      // tools are switched off: show them instead of connecting again.
      const alreadyHeld =
        key === GITHUB_CONNECTOR_KEY && (await githubAlreadyHeld());
      // The user left Connections while the read was pending; starting
      // authorization now would navigate away from their newer work.
      if (disposed) return;
      if (alreadyHeld) {
        view.openProvider('github');
        return;
      }
      await connectConnector({ key });
    } catch {
      toast.failure(`Couldn’t connect ${appSlug}`);
    }
  }
  const slackConnected = () =>
    capabilityFor(model(), 'slack')?.status === 'connected';

  return (
    <Show
      when={importSlackChannels()}
      fallback={
        <Show
          when={ready() && view.provider()}
          keyed
          fallback={
            <SettingsPage
              title="Integrations"
              bodyClass="mt-6 gap-4"
              contentClass="max-w-none px-8"
            >
              <Show when={error()}>
                <div
                  role="status"
                  class="flex items-center gap-3 text-sm text-ink-muted"
                >
                  Couldn't load agent tools.
                  <Button variant="secondary" size="sm" onClick={retry}>
                    Retry
                  </Button>
                </div>
              </Show>
              <Show
                when={ready() || error()}
                fallback={
                  <p class="text-sm text-ink-muted">Loading integrations…</p>
                }
              >
                <Suspense>
                  <IntegrationsOverview
                    {...props}
                    model={model}
                    agentToolsAvailable={!error()}
                  />
                </Suspense>
              </Show>
            </SettingsPage>
          }
        >
          {(provider) => <AiProviderPage model={model()} provider={provider} />}
        </Show>
      }
    >
      <Show
        when={ready()}
        fallback={
          <p class="text-sm text-ink-muted">Loading Slack connection…</p>
        }
      >
        <Suspense>
          <SlackChannelImportFlow
            connected={slackConnected()}
            onBack={() => setImportSlackChannels(false)}
          />
        </Suspense>
      </Show>
    </Show>
  );
}

function leftoverMatches(leftover: Leftover, query: string): boolean {
  return matchesIntegration(
    {
      name: leftover.title,
      description: leftover.kind === 'server' ? leftover.subtitle : '',
      categories: leftoverCategories(leftover),
    },
    query
  );
}

/**
 * Every integration in one list: custom MCP servers first, then those in use,
 * then the rest, then the app catalog. One search filters all of them.
 */
function IntegrationsOverview(
  props: IntegrationsViewProps & {
    model: Accessor<ConnectionsModel>;
    /** False when connector records failed to load. */
    agentToolsAvailable: boolean;
  }
) {
  const [query, setQuery] = createSignal('');
  const [addingCustom, setAddingCustom] = createSignal(false);
  const view = useConnectionsView();
  // The catalog is Pipedream's app directory; without Quewd's own Pipedream
  // project every request fails, so it is neither fetched nor shown.
  const integrations = useIntegrationGate();
  const catalogReady = () => integrations.ready('catalog');
  const catalog = createConnectorCatalogSearch(() => CATALOG_HIDDEN_SLUGS);
  const search = (value: string) => {
    setQuery(value);
    catalog.onSearchInput(value);
  };

  const agentTools = [
    useAgentProviderItem(props.model, 'slack'),
    useAgentProviderItem(props.model, 'linear'),
    useAgentProviderItem(props.model, 'notion'),
  ];
  const plugins = useAddPlugin();
  // A row Quewd cannot connect yet becomes its vendor's plugin (MCP server)
  // when there is one, else "Coming soon". A plugin row the user already
  // added (or that is connected the other way) is not suggested again.
  const gate = (item: IntegrationItem) => {
    const ready = integrations.ready(item.id);
    const plugin = suggestedPlugin(item.id);
    if (ready || !plugin || item.status !== 'available')
      return gateIntegration(item, ready);
    return pluginItem(item, plugin, plugins);
  };
  const pluginAdded = (item: IntegrationItem) => {
    const plugin = suggestedPlugin(item.id);
    return (
      plugin !== undefined &&
      item.statusLabel === 'Plugin (MCP)' &&
      props
        .model()
        .leftovers.some(
          (leftover) =>
            leftover.kind === 'server' &&
            isPluginServer(plugin, leftover.subtitle)
        )
    );
  };
  const emailItems = useEmailItems(props);
  const gatedEmail = createMemo(() => emailItems().map(gate));
  const gatedAgentTools = agentTools.map(gate);
  const addPlugin = addPluginItem(() => setAddingCustom(true));
  const otherItems = [
    gate(useGithubItem(props.model)),
    ...gatedAgentTools,
    gate(useGranolaItem()),
    ...useAiAppItems(props),
  ];
  // Agent tool rows need connector records; without them their state is unknown.
  // A server added from a suggested plugin keeps its vendor's row: icon,
  // what q. can do with it, and category.
  const vendorItems = otherItems.filter(
    (item) => suggestedPlugin(item.id) !== undefined
  );
  const lookOf = (leftover: Leftover): LeftoverLook | undefined => {
    if (leftover.kind !== 'server') return undefined;
    const plugin = SUGGESTED_PLUGINS.find((candidate) =>
      isPluginServer(candidate, leftover.subtitle)
    );
    const item =
      plugin && vendorItems.find((candidate) => candidate.id === plugin.id);
    if (!plugin || !item) return undefined;
    return {
      get icon() {
        return item.icon;
      },
      description: plugin.description,
      categories: item.categories,
    };
  };
  const matching = () =>
    [...gatedEmail(), ...otherItems].filter(
      (item) =>
        (props.agentToolsAvailable || !gatedAgentTools.includes(item)) &&
        !pluginAdded(item) &&
        matchesIntegration(item, query())
    );
  const inUse = () => matching().filter((item) => item.status !== 'available');
  // Rows that can connect now come before the ones coming soon.
  const available = () => {
    const rest = matching().filter((item) => item.status === 'available');
    // The store apps list only what connects now.
    return [
      ...rest.filter((item) => !item.comingSoon),
      ...(isNativeStore() ? [] : rest.filter((item) => item.comingSoon)),
    ];
  };
  const leftovers = () =>
    props.model().leftovers.filter((row) => leftoverMatches(row, query()));
  // Servers the user added themselves lead the list.
  const customLeftovers = () =>
    leftovers().filter((leftover) => leftover.kind === 'server');
  // An app with a row of its own above (Granola) shows only there.
  const otherLeftovers = () =>
    leftovers().filter(
      (leftover) =>
        leftover.kind === 'app' && !OWN_ROW_APPS.has(leftover.appSlug)
    );

  // Every app the user holds already has a row above.
  const alreadyHave = createMemo(
    () =>
      new Set<string>([
        ...props.model().capabilities.map((row) => row.provider),
        ...props
          .model()
          .leftovers.flatMap((leftover) =>
            leftover.kind === 'app' ? [leftover.appSlug] : []
          ),
      ])
  );
  const catalogEntries = createMemo(() =>
    props.agentToolsAvailable && catalogReady()
      ? catalog.entries().filter(
          (entry) =>
            !alreadyHave().has(entry.slug) &&
            matchesIntegration(
              {
                name: entry.name,
                description: `${entry.description ?? ''} ${entry.slug}`,
                categories: entry.categories ?? [],
              },
              query()
            )
        )
      : []
  );
  const nothingMatches = () =>
    matching().length === 0 &&
    leftovers().length === 0 &&
    catalogEntries().length === 0 &&
    !(catalogReady() && catalog.query.isFetching);

  return (
    <>
      <div class="flex items-center gap-2">
        <SearchBar
          size="sm"
          label="Search integrations"
          placeholder="Search integrations"
          value={query()}
          onValueChange={search}
          onEscape={() => search('')}
          class="min-w-0 flex-1"
        />
        <Show when={props.agentToolsAvailable}>
          <Button
            variant="secondary"
            size="md"
            title={ADD_PLUGIN_DESCRIPTION}
            onClick={() => setAddingCustom(true)}
          >
            <PlusIcon class="size-4" /> {ADD_PLUGIN_LABEL}
          </Button>
        </Show>
      </div>
      <IntegrationsTable
        after={
          <Show when={nothingMatches()}>
            <p class="px-3 py-6 text-sm text-ink-muted">
              No integrations match “{query().trim()}”.
            </p>
          </Show>
        }
      >
        <Show
          when={
            props.agentToolsAvailable && matchesIntegration(addPlugin, query())
          }
        >
          <IntegrationItemRow item={addPlugin} />
        </Show>
        <For each={customLeftovers()}>
          {(leftover) => (
            <LeftoverRow leftover={leftover} look={lookOf(leftover)} />
          )}
        </For>
        <For each={inUse()}>{(item) => <IntegrationItemRow item={item} />}</For>
        <For each={otherLeftovers()}>
          {(leftover) => <LeftoverRow leftover={leftover} />}
        </For>
        <For each={available()}>
          {(item) => <IntegrationItemRow item={item} />}
        </For>
        <Show when={props.agentToolsAvailable && catalogReady()}>
          <CatalogRows catalog={catalog} entries={catalogEntries} />
        </Show>
      </IntegrationsTable>
      <AddCustomMcpDialog
        open={addingCustom()}
        onOpenChange={setAddingCustom}
        onAdded={view.showOverview}
      />
    </>
  );
}
