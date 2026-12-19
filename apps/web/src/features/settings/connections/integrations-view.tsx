import { SearchBar } from '@app/components/view-shell';
import { toast } from '@core/component/Toast/Toast';
import { ConnectProgressProvider } from '@core/connectors/connect-progress';
import {
  clearPendingConnectApp,
  pendingConnectApp,
} from '@core/connectors/pendingConnect';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import PlugsIcon from '@icon/system/regular/plugs.svg';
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
import { Button, Dropdown } from '@ui';
import { ResultAsync } from 'neverthrow';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  on,
  onCleanup,
  Show,
  Suspense,
  Switch,
} from 'solid-js';
import { SETTINGS_SEARCH_MISS } from '../components/settings-search-target';
import { AddButtonStyleContext } from '../integration-ui';
import { SettingsPage } from '../primitives';
import { AddMcpPage } from './add-mcp-page';
import { useAddPlugin } from './add-plugin';
import { AiProviderPage } from './ai-provider';
import { CatalogRows } from './catalog-rows';
import { ConnectBanner } from './connect-banner';
import { DirectoryHeading, NEW_IN_DIRECTORY } from './directory-sections';
import { ImportSkillsDialog } from './import-skills-dialog';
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
import { PluginDetailPage } from './plugin-detail';
import { pluginItem } from './plugin-rows';
import { PluginsTabs } from './plugins-tabs';
import { createPrompt, PromptsPanel } from './prompts-panel';
import { CATALOG_HIDDEN_SLUGS, OWN_ROW_APPS } from './provider-meta';
import { SkillsPanel, useSkillRows } from './skills-panel';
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

const ADD_MCP_LABEL = 'Add MCP server';

type IntegrationsViewProps = IntegrationItemHosts & {
  initialProvider?: ProviderId;
};

export function IntegrationsView(props: IntegrationsViewProps) {
  const view = createConnectionsViewState({ provider: props.initialProvider });
  return (
    <ConnectionsViewProvider value={view}>
      <ConnectProgressProvider>
        <ConnectionsContent {...props} />
      </ConnectProgressProvider>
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
            <Show
              when={ready() || error()}
              fallback={
                <SettingsPage title="Integrations" contentClass="max-w-[820px]">
                  <p class="text-sm text-ink-muted">Loading integrations…</p>
                </SettingsPage>
              }
            >
              <Suspense>
                <IntegrationsOverview
                  {...props}
                  model={model}
                  agentToolsAvailable={!error()}
                  failed={Boolean(error())}
                  retry={retry}
                />
              </Suspense>
            </Show>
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
    failed: boolean;
    retry: () => void;
  }
) {
  const view = useConnectionsView();
  const { page, tab, setTab, browseTab, setBrowseTab } = view;
  const [query, setQuery] = createSignal('');
  const skills = useSkillRows();
  const detailLeftover = () =>
    props.model().leftovers.find((row) => row.key === view.detailKey());
  const [importingSkills, setImportingSkills] = createSignal(false);
  // The search belongs to Browse: every other page starts without it, so the
  // tabs never filter by a query whose search bar is not on screen.
  const goTo = (next: 'list' | 'browse' | 'add-mcp') => {
    search('');
    view.setPage(next);
  };
  const openBrowse = (searchFor = '') => {
    search(searchFor);
    setBrowseTab('plugins');
    view.setPage('browse');
  };
  // A settings search hit for an integration that is not on the list yet
  // (not connected) opens the directory at it.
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
  const otherItems = [
    gate(useGithubItem(props.model)),
    ...gatedAgentTools,
    gate(useGranolaItem()),
    ...useAiAppItems(props),
  ];
  // Agent tool rows need connector records; without them their state is unknown.
  // A server added from a suggested plugin keeps its vendor's row: icon,
  // what iQ can do with it, and category.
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
  // Directory sections: what Quewd added lately is "New", the rest of the
  // featured rows are "Popular".
  const fresh = () =>
    available().filter((item) => NEW_IN_DIRECTORY.has(item.id));
  const popular = () =>
    available().filter((item) => !NEW_IN_DIRECTORY.has(item.id));
  const inUse = () => matching().filter((item) => item.status !== 'available');
  // Only what connects now, on every surface: nothing "Coming soon".
  const available = () =>
    matching().filter(
      (item) => item.status === 'available' && !item.comingSoon
    );
  makeEventListener(window, SETTINGS_SEARCH_MISS, (event) => {
    const target = (event as CustomEvent<string>).detail.toLowerCase();
    if (page() !== 'list') return;
    const known = [...gatedEmail(), ...otherItems].some(
      (item) => item.name.toLowerCase() === target
    );
    if (known) openBrowse(target);
  });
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

  const skillsMatching = () =>
    skills().filter((row) =>
      matchesIntegration(
        { name: row.name, description: row.scope, categories: [] },
        query()
      )
    );
  const tabDefs = createMemo(() => [
    { value: 'plugins' as const, label: 'Plugins', count: inUse().length },
    { value: 'apps' as const, label: 'Apps', count: otherLeftovers().length },
    { value: 'mcps' as const, label: 'MCPs', count: customLeftovers().length },
    { value: 'skills' as const, label: 'Skills', count: skills().length },
    { value: 'prompts' as const, label: 'Prompts' },
  ]);
  const addMenu = () => (
    <Dropdown>
      <Dropdown.Trigger variant="secondary" size="md" aria-label="Add">
        Add
        <CaretDownIcon class="size-3.5" />
      </Dropdown.Trigger>
      <Dropdown.Content class="w-56">
        <Dropdown.Group>
          <Dropdown.Item onSelect={() => goTo('add-mcp')}>
            <PlugsIcon class="size-4" />
            {ADD_MCP_LABEL}
          </Dropdown.Item>
          <Dropdown.Item onSelect={() => openBrowse()}>
            <PlusIcon class="size-4" />
            Connect an app
          </Dropdown.Item>
          <Dropdown.Item
            onSelect={() => fireAndForget(createPrompt(), 'create-prompt')}
          >
            <PlusIcon class="size-4" />
            New prompt
          </Dropdown.Item>
          <Dropdown.Item onSelect={() => setImportingSkills(true)}>
            <PlusIcon class="size-4" />
            Import skills
          </Dropdown.Item>
        </Dropdown.Group>
      </Dropdown.Content>
    </Dropdown>
  );
  const retryBanner = (
    <Show when={props.failed}>
      <div
        role="status"
        class="flex items-center gap-3 pb-3 text-sm text-ink-muted"
      >
        Couldn't load agent tools.
        <Button variant="secondary" size="sm" onClick={props.retry}>
          Retry
        </Button>
      </div>
    </Show>
  );
  const emptyHint = (text: string) => (
    <p class="px-1 py-10 text-center text-sm text-ink-muted">{text}</p>
  );

  return (
    <>
      <Switch>
        <Match when={page() === 'add-mcp'}>
          <AddMcpPage
            onBack={() => goTo('list')}
            onAdded={() => {
              goTo('list');
              setTab('mcps');
            }}
          />
        </Match>
        <Match when={page() === 'detail' && detailLeftover()}>
          {(leftover) => (
            <PluginDetailPage
              leftover={leftover()}
              icon={lookOf(leftover())?.icon}
              description={
                lookOf(leftover())?.description ??
                (leftover().kind === 'server'
                  ? (leftover() as { subtitle: string }).subtitle
                  : 'Agents can use this app when you ask them to.')
              }
              onBack={() => goTo('list')}
            />
          )}
        </Match>
        <Match when={page() === 'browse'}>
          <SettingsPage
            title="Browse directory"
            showTitleInSheet
            onBack={() => goTo('list')}
            backLabel="Integrations"
            contentClass="max-w-[960px]"
            actions={addMenu()}
          >
            <div class="flex flex-col gap-4">
              <ConnectBanner />
              <SearchBar
                size="sm"
                label="Search integrations"
                placeholder="Search integrations"
                value={query()}
                onValueChange={search}
                onEscape={() => search('')}
                class="min-w-0"
              />
              <PluginsTabs
                label="Directory"
                value={browseTab()}
                onChange={setBrowseTab}
                tabs={[
                  { value: 'plugins', label: 'Plugins' },
                  { value: 'skills', label: 'Skills' },
                ]}
              >
                <PluginsTabs.Panel value="plugins">
                  <AddButtonStyleContext.Provider value={true}>
                    <IntegrationsTable
                      grid
                      after={
                        <Show when={nothingMatches()}>
                          <p class="px-3 py-6 text-sm text-ink-muted">
                            No integrations match “{query().trim()}”.
                          </p>
                        </Show>
                      }
                    >
                      <Show when={inUse().length > 0}>
                        <DirectoryHeading>Added</DirectoryHeading>
                      </Show>
                      <For each={inUse()}>
                        {(item) => <IntegrationItemRow item={item} />}
                      </For>
                      <Show when={popular().length > 0}>
                        <DirectoryHeading>Popular</DirectoryHeading>
                      </Show>
                      <For each={popular()}>
                        {(item) => <IntegrationItemRow item={item} />}
                      </For>
                      <Show when={fresh().length > 0}>
                        <DirectoryHeading>New</DirectoryHeading>
                      </Show>
                      <For each={fresh()}>
                        {(item) => <IntegrationItemRow item={item} />}
                      </For>
                      <Show when={props.agentToolsAvailable && catalogReady()}>
                        <DirectoryHeading>All apps</DirectoryHeading>
                        <CatalogRows
                          catalog={catalog}
                          entries={catalogEntries}
                        />
                      </Show>
                    </IntegrationsTable>
                  </AddButtonStyleContext.Provider>
                </PluginsTabs.Panel>
                <PluginsTabs.Panel value="skills">
                  <SkillsPanel rows={skillsMatching} />
                </PluginsTabs.Panel>
              </PluginsTabs>
            </div>
          </SettingsPage>
        </Match>
        <Match when={true}>
          <SettingsPage
            title="Integrations"
            description="Manage plugins, skills, and MCPs"
            contentClass="max-w-[820px]"
            bodyClass="mt-5"
            actions={
              <div class="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => openBrowse()}
                >
                  Browse directory
                </Button>
                <Show when={props.agentToolsAvailable}>{addMenu()}</Show>
              </div>
            }
          >
            <ConnectBanner />
            {retryBanner}
            <div class="flex flex-col gap-3">
              <PluginsTabs
                label="Integrations"
                value={tab()}
                onChange={setTab}
                tabs={tabDefs()}
              >
                <PluginsTabs.Panel value="plugins">
                  <IntegrationsTable
                    after={
                      <Show when={inUse().length === 0}>
                        {emptyHint(
                          'Nothing added yet. Browse the directory to connect an app.'
                        )}
                      </Show>
                    }
                  >
                    <For each={inUse()}>
                      {(item) => <IntegrationItemRow item={item} />}
                    </For>
                  </IntegrationsTable>
                </PluginsTabs.Panel>
                <PluginsTabs.Panel value="apps">
                  <IntegrationsTable
                    after={
                      <Show when={otherLeftovers().length === 0}>
                        {emptyHint('No connected apps yet.')}
                      </Show>
                    }
                  >
                    <For each={otherLeftovers()}>
                      {(leftover) => (
                        <LeftoverRow
                          leftover={leftover}
                          onOpen={() => view.openDetail(leftover.key)}
                        />
                      )}
                    </For>
                  </IntegrationsTable>
                </PluginsTabs.Panel>
                <PluginsTabs.Panel value="mcps">
                  <IntegrationsTable
                    after={
                      <Show when={customLeftovers().length === 0}>
                        {emptyHint(
                          'No MCP servers yet. Use Add to connect one.'
                        )}
                      </Show>
                    }
                  >
                    <For each={customLeftovers()}>
                      {(leftover) => (
                        <LeftoverRow
                          leftover={leftover}
                          look={lookOf(leftover)}
                          onOpen={() => view.openDetail(leftover.key)}
                        />
                      )}
                    </For>
                  </IntegrationsTable>
                </PluginsTabs.Panel>
                <PluginsTabs.Panel value="skills">
                  <SkillsPanel rows={skills} />
                </PluginsTabs.Panel>
                <PluginsTabs.Panel value="prompts">
                  <PromptsPanel />
                </PluginsTabs.Panel>
              </PluginsTabs>
            </div>
          </SettingsPage>
        </Match>
      </Switch>
      <ImportSkillsDialog
        open={importingSkills()}
        onClose={() => setImportingSkills(false)}
      />
    </>
  );
}
