import {
  createContext,
  createSignal,
  type ParentProps,
  useContext,
} from 'solid-js';
import type { ProviderId } from './model';

export type ListTab = 'plugins' | 'apps' | 'mcps' | 'skills' | 'prompts';
export type OverviewPage = 'list' | 'browse' | 'add-mcp' | 'detail';

/** Scope provider navigation to each mounted Integrations page. */
export function createConnectionsViewState(initial?: {
  provider?: ProviderId;
}) {
  const [provider, setProvider] = createSignal<ProviderId | null>(
    initial?.provider ?? null
  );
  // The overview's page and tabs live here, not in the overview, so Back from
  // a provider page returns to the tab the user left.
  const [page, setPage] = createSignal<OverviewPage>('list');
  const [detailKey, setDetailKey] = createSignal<string>();
  const [tab, setTab] = createSignal<ListTab>('plugins');
  const [browseTab, setBrowseTab] = createSignal<'plugins' | 'skills'>(
    'plugins'
  );
  return {
    page,
    setPage,
    tab,
    setTab,
    detailKey,
    openDetail: (key: string) => {
      setDetailKey(key);
      setPage('detail');
    },
    browseTab,
    setBrowseTab,
    provider,
    showOverview: () => {
      setProvider(null);
    },
    openProvider: (id: ProviderId) => setProvider(id),
    closeProvider: () => setProvider(null),
  };
}

const ConnectionsViewContext =
  createContext<ReturnType<typeof createConnectionsViewState>>();

export function ConnectionsViewProvider(
  props: ParentProps<{ value?: ReturnType<typeof createConnectionsViewState> }>
) {
  const value = props.value ?? createConnectionsViewState();
  return (
    <ConnectionsViewContext.Provider value={value}>
      {props.children}
    </ConnectionsViewContext.Provider>
  );
}

export function useConnectionsView() {
  const value = useContext(ConnectionsViewContext);
  if (!value) throw new Error('ConnectionsViewProvider is required');
  return value;
}
