import {
  clearPendingConnectApp,
  requestConnectApp,
} from '@core/connectors/pendingConnect';
import type { Connector, ConnectorStatus } from '@queries/connectors';
import type { ImportState } from '@queries/import';
import type { Harness } from '@service-storage/client';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { createSignal, type JSX } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTINGS_SEARCH_MISS } from '../components/settings-search-target';
import { IntegrationsView } from './integrations-view';
import { useConnectionsView } from './view-state';

const mocks = vi.hoisted(() => ({
  connectors: [] as Connector[],
  connect: vi.fn(),
  readConnectors: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  discover: vi.fn(),
  importChannels: vi.fn(),
  failure: vi.fn(),
  granolaConnected: false,
  harnesses: [] as Harness[],
  addServer: vi.fn(),
}));
const [state, setState] = createSignal<ImportState>({ runs: [], entities: [] });
// The tab list measures itself; jsdom has no ResizeObserver.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
);

vi.mock('@core/context/user', () => ({ useUserId: () => () => 'me' }));
vi.mock('@queries/team/teams', () => ({
  useCurrentTeamQuery: () => ({
    isSuccess: true,
    data: { team: { id: 'team' } },
  }),
}));
vi.mock('@core/component/Toast/Toast', () => ({
  toast: { failure: mocks.failure, success: vi.fn() },
}));
// The real import module loads websocket infrastructure during initialization.
vi.mock('@service-connection/websocket', () => ({
  createConnectionWebsocketEffect: vi.fn(),
  // Modules the view pulls in register their handlers at import time.
  ws: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
}));
// The server's list; everything else in the view reads it through the hook.
vi.mock('@queries/connectors', async () => {
  const apps = await import('@core/connectors/quewd-apps');
  return {
    // The server can connect everything when the build stub says `all`, and
    // nothing otherwise, through the real gating rules.
    useIntegrationGate: () => {
      const server = () => {
        const all = import.meta.env.VITE_QUEWD_INTEGRATIONS_READY === 'all';
        return { apps: all, github: all, directApps: [] };
      };
      return {
        ready: (id: string) => apps.isIntegrationReady(id, undefined, server()),
        canConnect: (slug: string) =>
          apps.canConnectApp(slug, undefined, server()),
      };
    },
    GITHUB_CONNECTOR_KEY: 'app/github',
    appConnectorKey: (slug: string) => `app/${slug}`,
    connectConnector: mocks.connect,
    readConnectors: mocks.readConnectors,
    useConnectors: () => ({
      list: () => mocks.connectors,
      ready: () => true,
      error: () => false,
      retry: vi.fn(),
    }),
    useConnectorCatalogIconsQuery: () => ({ isPending: true, data: undefined }),
    createConnectorCatalogSearch: () => ({
      search: () => '',
      searchInput: () => '',
      onSearchInput: vi.fn(),
      entries: () => [],
      query: { isFetching: false },
    }),
    useUpdateConnectorMutation: () => ({
      mutate: mocks.update,
      isPending: false,
    }),
    useRemoveConnectorMutation: () => ({
      mutate: mocks.remove,
      isPending: false,
    }),
    useAddConnectorServerMutation: () => ({
      mutateAsync: mocks.addServer,
      isPending: false,
    }),
  };
});
// Pairing status reads the harness list.
vi.mock('@queries/harnesses/harnesses', () => ({
  useHarnessesQuery: () => ({ isSuccess: true, data: mocks.harnesses }),
}));
vi.mock('@queries/storage/system-skills', () => ({
  useSystemSkillsQuery: () => ({
    skills: () => [{ id: 'sys-1', name: 'summarize' }],
  }),
}));
vi.mock('@queries/soup/quick-access-skills', () => ({
  useQuickAccessSkillsQuery: () => ({
    skills: () => [{ id: 'mine-1', name: 'weekly-review' }],
  }),
}));
// Stand-ins for rows whose real sources read account, team and email queries.
vi.mock('./integration-items', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./integration-items')>();
  const item = (name: string, Actions: () => JSX.Element) => ({
    id: name.toLowerCase(),
    name,
    icon: null,
    description: `${name} description`,
    categories: ['Agent tools'],
    get status() {
      return name === 'Granola' && mocks.granolaConnected
        ? ('connected' as const)
        : ('available' as const);
    },
    Actions,
  });
  return {
    ...actual,
    useEmailItems: () => () => [],
    useGithubItem: () => item('GitHub', () => null),
    useGranolaItem: () => item('Granola', () => null),
    useAgentProviderItem: (_model: unknown, provider: 'slack' | 'linear') =>
      item(provider === 'slack' ? 'Slack' : provider, () => {
        const view = useConnectionsView();
        return (
          <button onClick={() => view.openProvider(provider)}>
            Manage {provider}
          </button>
        );
      }),
  };
});
vi.mock('./catalog-rows', () => ({
  CatalogRows: () => <p>Integration catalog</p>,
}));
vi.mock('./ai-provider', () => ({
  AiProviderPage: (props: { provider: string }) => {
    const view = useConnectionsView();
    return (
      <>
        <h1>{props.provider} agent tools</h1>
        <button onClick={view.closeProvider}>Back to integrations</button>
      </>
    );
  },
}));
vi.mock('@queries/import', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@queries/import')>()),
  useImportQuery: () => ({
    isSuccess: true,
    get data() {
      return state();
    },
  }),
  useDiscoverMutation: () => ({ mutate: mocks.discover, isPending: false }),
  useRunImportMutation: () => ({
    mutate: mocks.importChannels,
    isPending: false,
  }),
}));
vi.mock('@ui', async () => ({
  ...(await vi.importActual('@ui')),
  Button: (props: JSX.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props} />
  ),
}));
vi.mock('../primitives', () => ({
  SettingsSurface: (props: { children: JSX.Element }) => (
    <div>{props.children}</div>
  ),
  SettingsPage: (props: {
    title: string;
    description: string;
    actions?: JSX.Element;
    children: JSX.Element;
    onBack?: () => void;
  }) => (
    <section>
      <h1>{props.title}</h1>
      <p>{props.description}</p>
      {props.actions}
      {props.children}
      <button onClick={props.onBack}>Back</button>
    </section>
  ),
  SettingsSection: (props: { title: string; children: JSX.Element }) => (
    <section aria-label={props.title}>
      <h2>{props.title}</h2>
      {props.children}
    </section>
  ),
  SettingsCard: (props: { children: JSX.Element }) => (
    <div>{props.children}</div>
  ),
  IntegrationRow: (props: {
    title: JSX.Element;
    description?: JSX.Element;
    children?: JSX.Element;
  }) => (
    <div>
      <span>{props.title}</span>
      <span>{props.description}</span>
      {props.children}
    </div>
  ),
}));

function connector(
  target: Connector['target'],
  name: string,
  status: ConnectorStatus = 'connected',
  overrides: Partial<Connector> = {}
): Connector {
  return {
    key:
      target.type === 'app'
        ? `app/${target.slug}`
        : `server/${btoa(target.url).replace(/=+$/, '')}`,
    target,
    name,
    status,
    connectable: true,
    mcp: true,
    api: false,
    importAvailable: false,
    ...overrides,
  };
}

const CUSTOM_SERVER = connector(
  { type: 'server', url: 'https://tools.example.com/mcp' },
  'Team tools'
);

beforeEach(() => {
  vi.clearAllMocks();
  // Every Quewd app registered, so rows behave as they will once live.
  vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', 'all');
  clearPendingConnectApp();
  mocks.connectors = [];
  mocks.readConnectors.mockResolvedValue([]);
  mocks.granolaConnected = false;
  mocks.harnesses = [];
  setState({ runs: [], entities: [] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

/** The directory lists every integration, added ones first. */
function openBrowse() {
  fireEvent.click(screen.getByRole('button', { name: 'Browse directory' }));
}
async function openTab(name: string) {
  const tab = screen.getByRole('tab', { name: new RegExp(`^${name}`) });
  await userEvent.click(tab);
  await waitFor(() =>
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(
      tab.id
    )
  );
}
const names = () =>
  screen
    .getAllByRole('row')
    .map((row) => row.querySelector('[data-integration-name]')?.textContent)
    .filter(Boolean);

function startImport() {
  requestConnectApp('slack', 'import-slack-channels');
  render(() => (
    <IntegrationsView
      onOpenEmailSettings={() => {}}
      onOpenQuewdMcp={() => {}}
      onOpenLocalAgents={() => {}}
    />
  ));
}

function provideChannels() {
  setState({
    runs: [],
    entities: ['general', 'random'].map((name) => ({
      id: name,
      foreign_id: `C${name}`,
      source: 'slack',
      kind: 'channel',
      status: 'staged',
      initiator: 'manual',
      user_id: 'me',
      created_at: '',
      updated_at: '',
      metadata: { name, members_resolved: true, participants: [] },
    })),
  });
}

describe('Slack channel import handoff', () => {
  it('reuses a connection, discovers channels and imports only the selected channels', async () => {
    mocks.connectors = [connector({ type: 'app', slug: 'slack' }, 'Slack')];
    startImport();
    await screen.findByText('Import channels without history');
    expect(mocks.connect).not.toHaveBeenCalled();
    expect(mocks.discover).toHaveBeenCalledExactlyOnceWith(
      'slack',
      expect.any(Object)
    );
    expect(mocks.importChannels).not.toHaveBeenCalled();
    provideChannels();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select general' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 channel' }));
    expect(mocks.importChannels).toHaveBeenCalledWith(
      { importIds: ['general'], discardIds: [] },
      expect.any(Object)
    );
  });

  it('waits for authorization, then automatically discovers channels', async () => {
    let authorize!: (outcome: string) => void;
    mocks.connect.mockReturnValueOnce(
      new Promise((resolve) => {
        authorize = resolve;
      })
    );
    startImport();
    await screen.findByRole('button', { name: 'Connecting Slack…' });
    expect(mocks.connect).toHaveBeenCalledExactlyOnceWith({
      key: 'app/slack',
    });
    expect(mocks.discover).not.toHaveBeenCalled();
    authorize('connected');
    await waitFor(() => expect(mocks.discover).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: 'Find channels' })).toBeTruthy();
    expect(mocks.importChannels).not.toHaveBeenCalled();
  });

  it('allows retry after cancelling authorization without discovering or importing', async () => {
    mocks.connect.mockResolvedValueOnce('closed');
    startImport();
    await screen.findByRole('button', { name: 'Connect Slack to continue' });
    expect(mocks.discover).not.toHaveBeenCalled();
    mocks.connect.mockResolvedValueOnce('connected');
    fireEvent.click(
      screen.getByRole('button', { name: 'Connect Slack to continue' })
    );
    await waitFor(() => expect(mocks.discover).toHaveBeenCalledOnce());
    expect(mocks.importChannels).not.toHaveBeenCalled();
  });

  it('preserves ordinary external connector requests', async () => {
    mocks.connect.mockResolvedValueOnce('connected');
    requestConnectApp('linear');
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
        onOpenLocalAgents={() => {}}
      />
    ));
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith({ key: 'app/linear' })
    );
    expect(mocks.discover).not.toHaveBeenCalled();
  });
});

describe('GitHub connect requests', () => {
  function requestGithub() {
    requestConnectApp('github');
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
        onOpenLocalAgents={() => {}}
      />
    ));
  }

  it.each(['connected', 'disabled'] as const)(
    'shows GitHub agent tools instead of relinking a %s account',
    async (status) => {
      mocks.readConnectors.mockResolvedValueOnce([
        connector({ type: 'app', slug: 'github' }, 'GitHub', status),
      ]);
      requestGithub();
      await screen.findByText('github agent tools');
      expect(mocks.connect).not.toHaveBeenCalled();
    }
  );

  it('links an unlinked or expired account', async () => {
    mocks.readConnectors.mockResolvedValueOnce([
      connector({ type: 'app', slug: 'github' }, 'GitHub', 'needsReauth'),
    ]);
    mocks.connect.mockResolvedValueOnce('closed');
    requestGithub();
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith({ key: 'app/github' })
    );
    expect(screen.queryByText('github agent tools')).toBeNull();
  });

  it('links when the connector list cannot be read', async () => {
    mocks.readConnectors.mockRejectedValueOnce(new Error('offline'));
    mocks.connect.mockResolvedValueOnce('closed');
    requestGithub();
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith({ key: 'app/github' })
    );
  });
});

describe('unified Integrations page', () => {
  it('hides local harness setup when no allowed entry point is supplied', () => {
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    openBrowse();
    expect(
      screen.queryByRole('button', { name: 'Set up local agents' })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Set up Quewd in AI apps' })
    ).toBeTruthy();
  });

  it('opens the matching setup flow for each callout', () => {
    const onOpenQuewdMcp = vi.fn();
    const onOpenLocalAgents = vi.fn();
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={onOpenQuewdMcp}
        onOpenLocalAgents={onOpenLocalAgents}
      />
    ));
    openBrowse();
    fireEvent.click(
      screen.getByRole('button', { name: 'Set up Quewd in AI apps' })
    );
    expect(onOpenQuewdMcp).toHaveBeenCalledOnce();
    expect(onOpenLocalAgents).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: 'Set up local agents' })
    );
    expect(onOpenLocalAgents).toHaveBeenCalledOnce();
  });
  it('keeps custom servers, apps and connected integrations on their tabs and the rest in the directory', async () => {
    mocks.granolaConnected = true;
    mocks.connectors = [
      connector({ type: 'app', slug: 'posthog' }, 'PostHog'),
      CUSTOM_SERVER,
    ];
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    expect(names()).toEqual(['Granola']);
    await openTab('MCPs');
    await waitFor(() => expect(names()).toEqual(['Team tools']));
    await openTab('Apps');
    await waitFor(() => expect(names()).toEqual(['PostHog']));
    openBrowse();
    expect(names().slice(0, 1)).toEqual(['Granola']);
    expect(names()).toContain('GitHub');
    expect(screen.getByText('Integration catalog')).toBeTruthy();
  });

  it('lists native Linear and Notion connections as their vendors, with the server status', async () => {
    mocks.connectors = [
      connector(
        { type: 'server', url: 'https://mcp.linear.app/mcp' },
        'My issues',
        'needsReauth'
      ),
      connector(
        { type: 'server', url: 'https://mcp.notion.com/mcp' },
        'Notion',
        'connected'
      ),
      connector({ type: 'app', slug: 'stripe' }, 'Stripe', 'notConnected'),
    ];
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    await openTab('MCPs');
    const mcpRows = screen.getAllByRole('row').slice(1);
    await openTab('Apps');
    const appRows = screen.getAllByRole('row').slice(1);
    const rows = [...mcpRows, ...appRows];
    const row = (name: string) => {
      const found = rows.find((item) => item.textContent?.includes(name));
      if (!found) throw new Error(`no row for ${name}`);
      return found;
    };
    // A vendor's server shows as that vendor: what iQ can do, its category.
    expect(row('My issues').textContent).toContain(
      'iQ can create, read, and update Linear issues.'
    );
    expect(row('My issues').textContent).toContain('Needs sign-in');
    expect(row('Notion').textContent).toContain('Notion pages');
    // A held connection that no longer counts says so.
    expect(row('Stripe').textContent).toContain('Not connected');
  });

  it('signs in to a server that is not connected from its row, by the key the server gave', async () => {
    const linear = connector(
      { type: 'server', url: 'https://mcp.linear.app/mcp' },
      'My issues',
      'notConnected'
    );
    mocks.connectors = [linear];
    mocks.connect.mockResolvedValueOnce('closed');
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    await openTab('MCPs');
    fireEvent.click(screen.getByRole('button', { name: 'Connect My issues' }));
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith(
        expect.objectContaining({ key: linear.key })
      )
    );
  });

  it('shows one banner while a sign-in is open in the browser and clears it when done', async () => {
    mocks.connectors = [
      connector(
        { type: 'server', url: 'https://mcp.linear.app/mcp' },
        'My issues',
        'notConnected'
      ),
    ];
    let finish: (outcome: 'closed') => void = () => {};
    mocks.connect.mockImplementationOnce(
      (args: { onSignInOpened?: () => void }) => {
        args.onSignInOpened?.();
        return new Promise((resolve) => {
          finish = resolve;
        });
      }
    );
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    await openTab('MCPs');
    fireEvent.click(screen.getByRole('button', { name: 'Connect My issues' }));
    expect(
      await screen.findByText('Finish connecting My issues in your browser')
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open browser' })).toBeTruthy();
    finish('closed');
    await waitFor(() =>
      expect(screen.queryByText(/Finish connecting/)).toBeNull()
    );
  });

  it('keeps sign-in in the menu of a connected server', async () => {
    // A server can count as connected without a sign-in, so one that needs
    // OAuth must still be signable from its row.
    const tools = connector(
      { type: 'server', url: 'https://tools.example.com/mcp' },
      'Team tools',
      'connected'
    );
    mocks.connectors = [tools];
    mocks.connect.mockResolvedValueOnce('closed');
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    await openTab('MCPs');
    expect(
      screen.queryByRole('button', { name: 'Connect Team tools' })
    ).toBeNull();
    const more = screen.getByRole('button', { name: 'More' });
    fireEvent.keyDown(more, { key: 'Enter' });
    const signIn = await screen.findByRole('menuitem', { name: 'Sign in' });
    fireEvent.keyDown(signIn, { key: 'Enter' });
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith(
        expect.objectContaining({ key: tools.key })
      )
    );
  });

  it('turns an added server on and off with a switch and opens its page from the chevron', async () => {
    mocks.connectors = [
      connector(
        { type: 'server', url: 'https://tools.example.com/mcp' },
        'Team tools',
        'connected'
      ),
    ];
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    await openTab('MCPs');
    const toggle = screen.getByRole('switch', { name: 'Team tools on' });
    expect((toggle as HTMLInputElement).checked).toBe(true);
    await userEvent.click(
      screen.getByRole('button', { name: 'Open Team tools' })
    );
    expect(
      await screen.findByRole('button', { name: 'Uninstall' })
    ).toBeTruthy();
    expect(
      screen.getByRole('region', { name: 'Connected account' })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy();
  });

  it('offers Sign in on a server whose grant is dead', async () => {
    mocks.connectors = [
      connector(
        { type: 'server', url: 'https://tools.example.com/mcp' },
        'Team tools',
        'needsReauth'
      ),
    ];
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    await openTab('MCPs');
    expect(
      screen.getByRole('button', { name: 'Connect Team tools' })
    ).toBeTruthy();
  });

  it('shows an app with a row of its own only once', async () => {
    mocks.granolaConnected = true;
    mocks.connectors = [
      connector({ type: 'app', slug: 'granola' }, 'Granola'),
      connector({ type: 'app', slug: 'hubspot' }, 'HubSpot'),
    ];
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    expect(names().filter((name) => name === 'Granola')).toHaveLength(1);
    await openTab('Apps');
    await waitFor(() => expect(names()).toEqual(['HubSpot']));
  });

  it('filters every row by search', () => {
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    openBrowse();
    fireEvent.input(
      screen.getByRole('searchbox', { name: 'Search integrations' }),
      { target: { value: 'granola' } }
    );
    expect(screen.getByText('Granola')).toBeTruthy();
    expect(screen.queryByText('GitHub')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Set up Quewd in AI apps' })
    ).toBeNull();
  });

  it('leaves the directory search behind when going back to the list', () => {
    mocks.granolaConnected = true;
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    openBrowse();
    fireEvent.input(
      screen.getByRole('searchbox', { name: 'Search integrations' }),
      { target: { value: 'zzz-nothing' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(names()).toEqual(['Granola']);
  });

  it('names every control: a "+" only on rows not added yet, status dots are decoration', () => {
    mocks.granolaConnected = true;
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    openBrowse();
    for (const button of screen.getAllByRole('button')) {
      expect(
        (button.getAttribute('aria-label') || button.textContent || '').trim()
          .length
      ).toBeGreaterThan(0);
    }
    // The connected row keeps its words; it is not turned into a "+".
    const granola = screen
      .getAllByRole('row')
      .find((row) => row.textContent?.includes('Granola'));
    expect(granola?.querySelector('svg.size-4')).toBeNull();
    expect(screen.queryAllByRole('img', { name: '' })).toHaveLength(0);
  });

  it('opens the directory at an integration that a settings search hit finds missing', async () => {
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    window.dispatchEvent(
      new CustomEvent(SETTINGS_SEARCH_MISS, { detail: 'Granola' })
    );
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Browse directory' })
      ).toBeTruthy()
    );
    expect(names()).toContain('Granola');
  });

  it('returns from provider details to the page and tab the user left', async () => {
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
      />
    ));
    openBrowse();
    fireEvent.click(screen.getByRole('button', { name: 'Manage slack' }));
    expect(screen.queryByText('Integration catalog')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Back to integrations' })
    );
    expect(
      screen.getByRole('heading', { name: 'Browse directory' })
    ).toBeTruthy();
  });
});

describe('integrations without a Quewd app', () => {
  // Site audit 12-18: the web listed GitHub and Slack as "Coming soon"; every
  // surface now lists only what connects (the store apps already did).
  it('are not listed, unless already connected', () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    mocks.granolaConnected = true;
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
        onOpenLocalAgents={() => {}}
      />
    ));
    openBrowse();
    expect(screen.queryByText('Manage slack')).toBeNull();
    expect(screen.queryByText('Integration catalog')).toBeNull();
    expect(screen.queryAllByText('Coming soon')).toHaveLength(0);
    expect(screen.queryByText('Slack')).toBeNull();
    // Granola is connected, so it keeps its status instead.
    const granola = screen.getByText('Granola').closest('[role=row]');
    expect(granola?.textContent).toContain('Connected');
  });
});

describe('plugins (MCP servers) by URL', () => {
  const viewList = () =>
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
        onOpenLocalAgents={() => {}}
      />
    ));
  // The directory lists what can be added.
  const view = () => {
    viewList();
    openBrowse();
  };
  const row = (name: string) =>
    screen.getByText(name).closest('[role=row]') as HTMLElement;

  it('adds any MCP server by its URL from the Add menu', async () => {
    mocks.addServer.mockResolvedValue({ key: 'server/custom-key' });
    mocks.connect.mockResolvedValue('connected');
    viewList();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add' }), {
      key: 'Enter',
    });
    fireEvent.keyDown(
      await screen.findByRole('menuitem', { name: 'Add MCP server' }),
      { key: 'Enter' }
    );
    fireEvent.input(
      screen.getByPlaceholderText('https://mcp.example.com/mcp'),
      {
        target: { value: 'https://mcp.deepwiki.com/mcp' },
      }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save', hidden: true }));
    await vi.waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'server/custom-key' })
      )
    );
    expect(mocks.addServer).toHaveBeenCalledWith({
      name: 'Deepwiki',
      url: 'https://mcp.deepwiki.com/mcp',
    });
  });

  it('adds a server that takes an API key with the key and no sign-in', async () => {
    mocks.addServer.mockResolvedValue({ key: 'server/keyed' });
    mocks.connect.mockClear();
    viewList();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add' }), {
      key: 'Enter',
    });
    fireEvent.keyDown(
      await screen.findByRole('menuitem', { name: 'Add MCP server' }),
      { key: 'Enter' }
    );
    fireEvent.input(
      screen.getByPlaceholderText('https://mcp.example.com/mcp'),
      { target: { value: 'https://mcp.keyed.com/mcp' } }
    );
    fireEvent.input(
      screen.getByPlaceholderText(
        'For servers that take a key instead of a sign-in'
      ),
      {
        target: { value: 'sk-test' },
      }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save', hidden: true }));
    await vi.waitFor(() =>
      expect(mocks.addServer).toHaveBeenCalledWith({
        name: 'Keyed',
        url: 'https://mcp.keyed.com/mcp',
        apiKey: 'sk-test',
      })
    );
    expect(mocks.connect).not.toHaveBeenCalled();
  });

  it('opens the skills import from the Add menu while browsing the directory', async () => {
    viewList();
    openBrowse();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add' }), {
      key: 'Enter',
    });
    fireEvent.keyDown(
      await screen.findByRole('menuitem', { name: 'Import skills' }),
      { key: 'Enter' }
    );
    expect(
      await screen.findByRole('button', { name: 'Choose files or zip' })
    ).toBeTruthy();
  });

  function fillKeyedServer(header?: string) {
    viewList();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add' }), {
      key: 'Enter',
    });
    fireEvent.keyDown(
      screen.getByRole('menuitem', { name: 'Add MCP server' }),
      { key: 'Enter' }
    );
    fireEvent.input(
      screen.getByPlaceholderText('https://mcp.example.com/mcp'),
      { target: { value: 'https://mcp.keyed.com/mcp' } }
    );
    fireEvent.input(
      screen.getByPlaceholderText(
        'For servers that take a key instead of a sign-in'
      ),
      { target: { value: 'sk-test' } }
    );
    if (header)
      fireEvent.input(screen.getByPlaceholderText('X-Api-Key'), {
        target: { value: header },
      });
    fireEvent.click(screen.getByRole('button', { name: 'Save', hidden: true }));
  }

  it('sends the key under the header name the user gave', async () => {
    mocks.addServer.mockResolvedValue({ key: 'server/keyed' });
    fillKeyedServer('X-Api-Key');
    await vi.waitFor(() =>
      expect(mocks.addServer).toHaveBeenCalledWith({
        name: 'Keyed',
        url: 'https://mcp.keyed.com/mcp',
        apiKey: 'sk-test',
        apiKeyHeader: 'X-Api-Key',
      })
    );
  });

  it('says the key may have been refused when adding with a key fails', async () => {
    mocks.addServer.mockRejectedValue(new Error('refused'));
    fillKeyedServer();
    await vi.waitFor(() =>
      expect(mocks.failure).toHaveBeenCalledWith(
        expect.stringContaining('API key')
      )
    );
  });

  it('offers Linear, Notion and Granola as plugins, not Coming soon, without Quewd apps', () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    view();
    // The stand-in rows are named by provider id: 'linear', 'notion'.
    const rows = { Linear: 'linear', Notion: 'notion', Granola: 'Granola' };
    for (const [name, shown] of Object.entries(rows)) {
      expect(row(shown).textContent).not.toContain('Coming soon');
      expect(
        screen.getByRole('button', { name: `Connect ${name}` })
      ).toBeTruthy();
    }
    // Slack's own server takes no self-registered client: not listed.
    expect(screen.queryByText('Slack')).toBeNull();
  });

  it('adds the vendor server by its URL, then signs in with the key it gave', async () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    mocks.addServer.mockResolvedValue({ key: 'server/linear-key' });
    mocks.connect.mockResolvedValue('connected');
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Linear' }));
    await vi.waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'server/linear-key' })
      )
    );
    expect(mocks.addServer).toHaveBeenCalledWith({
      name: 'Linear',
      url: 'https://mcp.linear.app/mcp',
    });
  });

  it('says so when the vendor sign-in fails', async () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    mocks.addServer.mockResolvedValue({ key: 'server/notion-key' });
    mocks.connect.mockRejectedValue(new Error('refused'));
    mocks.readConnectors.mockResolvedValue([
      { key: 'server/notion-key', status: 'needsReauth' },
    ]);
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Notion' }));
    await vi.waitFor(() =>
      expect(mocks.failure).toHaveBeenCalledWith('Couldn’t sign in to Notion')
    );
  });

  it('says so and signs in to nothing when the server cannot be added', async () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    mocks.addServer.mockRejectedValue(new Error('bad url'));
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Granola' }));
    await vi.waitFor(() =>
      expect(mocks.failure).toHaveBeenCalledWith('Couldn’t add Granola')
    );
    expect(mocks.connect).not.toHaveBeenCalled();
  });

  it('does not suggest a plugin the user already added', async () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    mocks.connectors = [
      connector(
        { type: 'server', url: 'https://mcp.granola.ai/mcp' },
        'My meetings',
        'needsReauth'
      ),
    ];
    view();
    expect(
      screen.queryByRole('button', { name: 'Connect Granola' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await openTab('MCPs');
    expect(screen.getByText('My meetings')).toBeTruthy();
  });

  it('shows an added vendor plugin as its vendor, needing sign-in until it finishes', async () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    mocks.connectors = [
      connector(
        { type: 'server', url: 'https://mcp.linear.app/mcp' },
        'Linear',
        'needsReauth'
      ),
    ];
    viewList();
    await openTab('MCPs');
    const linear = row('Linear');
    expect(linear.textContent).toContain('Needs sign-in');
    expect(linear.textContent).toContain(
      'iQ can create, read, and update Linear issues.'
    );
    expect(linear.textContent).not.toContain('Connected');
    expect(screen.getByRole('button', { name: 'Connect Linear' })).toBeTruthy();
  });

  it('stays quiet when the user abandons the sign-in', async () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    mocks.addServer.mockResolvedValue({ key: 'server/notion-key' });
    mocks.connect.mockResolvedValue('closed');
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Notion' }));
    await vi.waitFor(() => expect(mocks.connect).toHaveBeenCalled());
    await Promise.resolve();
    expect(mocks.failure).not.toHaveBeenCalled();
  });

  it('stays quiet when a server with no sign-in refuses to start one', async () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    mocks.addServer.mockResolvedValue({ key: 'server/open-key' });
    mocks.connect.mockRejectedValue(new Error('no authorization'));
    mocks.readConnectors.mockResolvedValue([
      { key: 'server/open-key', status: 'connected' },
    ]);
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Granola' }));
    await vi.waitFor(() => expect(mocks.readConnectors).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mocks.failure).not.toHaveBeenCalled();
  });
});

describe('the pairing row', () => {
  function pairingRow() {
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={() => {}}
        onOpenLocalAgents={() => {}}
      />
    ));
    openBrowse();
    return screen
      .getByText('Coding agents on your computer (Claude Code, Codex and more)')
      .closest('[role=row]')?.textContent;
  }
  const mac = (overrides: Partial<Harness>): Harness => ({
    allow_permission_bypass: false,
    id: 'mac',
    kind: 'macrod',
    name: 'My Mac (Claude Code)',
    owner: { type: 'user', user_id: 'me' },
    access: 'owner',
    shared_team_ids: [],
    created_by: 'me',
    created_at: '',
    updated_at: '',
    connected: true,
    last_connected_at: null,
    ...overrides,
  });

  it('is Connected and names my paired computer when it is online', () => {
    mocks.harnesses = [mac({})];
    const row = pairingRow();
    expect(row).toContain('Connected');
    expect(row).toContain('My Mac (Claude Code)');
  });

  it('reads Offline when my paired computer is offline', () => {
    mocks.harnesses = [mac({ connected: false })];
    expect(pairingRow()).toContain('Offline');
  });

  it('offers Set up when only a teammate has a computer', () => {
    mocks.harnesses = [mac({ access: 'user' })];
    const row = pairingRow();
    expect(row).toContain('Set up');
    expect(row).not.toContain('Connected');
  });
});

describe('must not break: every connector stays reachable', () => {
  it('reaches every existing connector from the page and Connect opens its flow', async () => {
    vi.stubEnv('VITE_QUEWD_INTEGRATIONS_READY', '');
    const custom = connector(
      { type: 'server', url: 'https://tools.example.com/mcp' },
      'Team tools',
      'needsReauth'
    );
    mocks.connectors = [custom];
    mocks.addServer.mockResolvedValue({ key: 'server/linear-key' });
    mocks.connect.mockResolvedValue('connected');
    const onOpenQuewdMcp = vi.fn();
    const onOpenLocalAgents = vi.fn();
    render(() => (
      <IntegrationsView
        onOpenEmailSettings={() => {}}
        onOpenQuewdMcp={onOpenQuewdMcp}
        onOpenLocalAgents={onOpenLocalAgents}
      />
    ));
    // A server the user added: on the MCPs tab, its sign-in opens.
    await openTab('MCPs');
    fireEvent.click(screen.getByRole('button', { name: 'Connect Team tools' }));
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith(
        expect.objectContaining({ key: custom.key })
      )
    );
    // Everything else connects from the directory.
    openBrowse();
    for (const name of [
      'Connect Linear',
      'Connect Notion',
      'Connect Granola',
      'Set up Quewd in AI apps',
      'Set up local agents',
    ])
      expect(screen.getByRole('button', { name })).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Set up local agents' })
    );
    expect(onOpenLocalAgents).toHaveBeenCalledOnce();
    fireEvent.click(
      screen.getByRole('button', { name: 'Set up Quewd in AI apps' })
    );
    expect(onOpenQuewdMcp).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Linear' }));
    await waitFor(() =>
      expect(mocks.connect).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'server/linear-key' })
      )
    );
  });
});
