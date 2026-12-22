import 'fake-indexeddb/auto';
import {
  createMemoryHistory,
  createMemoryPaneStore,
  createSplitRouter,
} from '@app/lib/split-router';
import { SplitRouterProvider } from '@app/lib/split-router/solid/context';
import { PaneScope } from '@app/lib/split-router/solid/pane-scope';
import { taskDetailRoute, tasksSplitRoute } from '@app/routes/routes';
import { queryClient } from '@queries/client';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { QueryClientProvider } from '@tanstack/solid-query';
import { createRoot, type JSX } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { QuewScopeBar } from './components/QuewScopeBar';
import { TaskList } from './components/task-list/TaskList';
import type { TasksDataSource } from './queries/use-tasks-query';
import {
  type TasksViewContext,
  TasksViewProvider,
  useTasksView,
} from './tasks-view-context';

// Legacy Quew's Active / Past tabs on the quewd. page, mounted in the
// production provider and router with a stubbed data source: the count comes
// from the server's totals, one control sets the status filter, a click on
// Active brings back all of Active, Past groups by status newest first, and
// an empty Active points at Past only when Past has work.
const touch = { on: false };
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
vi.mock('@core/mobile/isTouchDevice', () => ({
  isTouchDevice: () => touch.on,
}));
vi.mock('@property/tags/drop-deleted-tags', () => ({
  useDropDeletedTags: () => {},
}));
vi.mock('@service-storage/websocket', () => ({
  storageWS: { reconnectIfDisconnected: vi.fn() },
  createWebSocketJob: vi.fn(),
}));
vi.mock('@service-connection/websocket', () => ({
  ws: {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    send: vi.fn(),
  },
  state: () => 'closed',
  createConnectionBlockWebsocketEffect: vi.fn(),
  createConnectionWebsocketEffect: vi.fn(),
}));
const splitPanelStub = {
  handle: {
    currentEntryState: () => undefined,
    registerEntryStateCaptor: () => () => {},
  },
  splitHotkeyScope: 'test',
  isPanelActive: () => true,
};
vi.mock('@components/app/split-layout/layoutUtils', () => ({
  useSplitPanel: () => splitPanelStub,
  useSplitPanelOrThrow: () => ({
    handle: {
      currentEntryState: () => undefined,
      registerEntryStateCaptor: () => () => {},
    },
    splitHotkeyScope: 'test',
    isPanelActive: () => true,
  }),
  withSplitPanelOwner: (_slot: string, create: () => unknown) => create(),
}));
vi.mock('@app/components/view-shell/use-inline-preview-layout', () => ({
  useInlinePreviewLayout: () => () => true,
}));
vi.mock('@components/app/createPreviewSelectionGuard', () => ({
  createPreviewSelectionGuard: () =>
    Object.assign(
      vi.fn(() => true),
      { canSelect: vi.fn(() => true) }
    ),
}));
vi.mock('@components/app/GlobalAppState', () => ({
  useGlobalNotificationSource: () => undefined,
}));
vi.mock('@core/context/user', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useUserId: () => () => 'viewer',
  useIsAuthenticated: () => () => true,
}));
vi.mock('@app/lib/analytics/posthog', () => ({
  useFeatureFlag: () => () => ({ enabled: true }),
}));
vi.mock('@property/hooks/useStartDateEnabled', () => ({
  useStartDatesOff: () => () => false,
  useStartDateEnabled: () => () => true,
}));
vi.mock('@property/tags/tag-sets-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTagSets: () => () => [],
  useTagSetsReady: () => () => true,
  useTagOptionSummaries: () => () => [],
}));
vi.mock('@app/components/view-shell', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useViewControlHotkeys: () => {},
  ViewSidebar: { Toggle: () => null },
}));
vi.mock('@app/components/view-shell/ListHeader', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ListHeaderSearch: () => null,
}));
vi.mock('@components/app/mobile/mobile-web-menu-parts', () => ({
  MobileWebTitle: (props: { children: JSX.Element }) => (
    <h1>{props.children}</h1>
  ),
}));

vi.mock('@app/features/next-soup/actions/use-entity-action-hotkeys', () => ({
  useEntityActionHotkeys: () => {},
}));
vi.mock('@app/features/quewd-data/queries', () => ({
  useQuewdItems: () => ({
    items: () => [],
    ready: () => true,
    error: () => false,
    retry: () => {},
  }),
}));

function createPhoneRouter(path: string) {
  const history = createMemoryHistory(path);
  const { router, dispose } = createRoot((dispose) => ({
    router: createSplitRouter({
      routes: {
        definitions: [{ ...tasksSplitRoute, children: [taskDetailRoute] }],
        defaultRoute: () => ({
          matches: [{ id: tasksSplitRoute.id, params: {} }],
        }),
      },
      history,
      paneStore: createMemoryPaneStore(),
      policy: {
        placeNewPane: () => ({ insertAt: 0 }),
        closeAction: () => ({ type: 'keep' }),
        activate: () => {},
      },
    }),
    dispose,
  }));
  return { router, history, dispose };
}

type Totals = { open?: number; past?: number };

async function mount(
  totals: () => Totals,
  options: {
    rows?: () => TasksDataSource['items'] extends () => infer R ? R : never;
    searching?: () => boolean;
    list?: boolean;
  } = {}
) {
  const phone = createPhoneRouter('/tasks');
  await phone.router.ready;
  const pane = phone.router.panes()[0]!;
  let view!: TasksViewContext;
  const Capture = () => {
    view = useTasksView();
    return options.list ? (
      <TaskList cards top={<QuewScopeBar />} />
    ) : (
      <QuewScopeBar />
    );
  };
  const source = (): TasksDataSource => ({
    items: () => options.rows?.() ?? [],
    isLoading: () => false,
    isFetching: () => false,
    isLoadingMore: () => false,
    error: () => undefined,
    refresh: async () => {},
    hasMore: () => false,
    loadMore: async () => {},
    loadMoreGroup: async () => {},
    sortsSearchResults: false,
    boardSearching: () => options.searching?.() ?? false,
    quewTotals: { open: () => totals().open, past: () => totals().past },
  });
  const { unmount } = render(() => (
    <QueryClientProvider client={queryClient}>
      <SplitRouterProvider router={phone.router}>
        <PaneScope pane={pane}>
          <TasksViewProvider sourceFactory={source}>
            <Capture />
          </TasksViewProvider>
        </PaneScope>
      </SplitRouterProvider>
    </QueryClientProvider>
  ));
  await phone.router.settled();
  return {
    view: () => view,
    close: () => {
      unmount();
      phone.router.dispose();
      phone.dispose();
    },
  };
}

const openStatusFilter = async () => {
  const trigger = document.querySelector<HTMLElement>(
    '[data-quew-status-filter]'
  );
  if (!trigger) throw new Error('no status filter');
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  return trigger;
};
const openCount = () =>
  document.querySelector('[data-quew-open-count]')?.textContent ?? null;

describe("legacy Quew's tabs", () => {
  it("shows the server's open total, and nothing until it is known", async () => {
    const cases: [Totals, string | null][] = [
      [{}, null],
      [{ open: 7, past: 2 }, '7 open tasks'],
      [{ open: 1 }, '1 open task'],
      [{ open: 0 }, '0 open tasks'],
    ];
    for (const [totals, label] of cases) {
      const page = await mount(() => totals);
      try {
        page
          .view()
          .setFacets({ status: ['in-progress', 'in-review', 'not-started'] });
        await Promise.resolve();
        expect(openCount()).toBe(label);
      } finally {
        page.close();
      }
    }
  });

  it('counts each search result once while searching', async () => {
    const entity = (id: string, groupId: string) => ({
      kind: 'entity' as const,
      id: `${groupId}:${id}`,
      groupId,
      entity: { id, type: 'task' },
    });
    const page = await mount(() => ({ open: 40 }), {
      searching: () => true,
      rows: () =>
        [entity('a', 'sam'), entity('a', 'lee'), entity('b', 'sam')] as never,
    });
    try {
      page
        .view()
        .setFacets({ status: ['in-progress', 'in-review', 'not-started'] });
      expect(await screen.findByText('2 open tasks')).toBeTruthy();
    } finally {
      page.close();
    }
  });

  it('one status control: Late, an honest label, and Active brings all of it back', async () => {
    const page = await mount(() => ({ open: 3, past: 1 }));
    try {
      page
        .view()
        .setFacets({ status: ['in-progress', 'in-review', 'not-started'] });
      await openStatusFilter();
      const late = await screen.findByRole('menuitemradio', { name: 'Late' });
      late.focus();
      fireEvent.keyDown(late, { key: 'Enter' });
      expect(page.view().state.dueDate).toEqual({ type: 'overdue' });
      expect([...(page.view().state.facets.status ?? [])].sort()).toEqual([
        'in-progress',
        'not-started',
      ]);
      expect(
        document.querySelector('[data-quew-status-filter]')?.textContent
      ).toContain('Late');
      // A repeat click on the Active tab goes back to the whole of Active.
      const active = document.querySelector<HTMLInputElement>(
        'input[value="active"]'
      );
      expect(active).toBeTruthy();
      fireEvent.click(active!);
      expect(page.view().state.dueDate).toBeUndefined();
      expect([...(page.view().state.facets.status ?? [])].sort()).toEqual([
        'in-progress',
        'in-review',
        'not-started',
      ]);
      // A due choice that is none of legacy's says so.
      page.view().setState('dueDate', { type: 'next_7_days' });
      await Promise.resolve();
      expect(
        document.querySelector('[data-quew-status-filter]')?.textContent
      ).toContain('Filtered');
    } finally {
      page.close();
    }
  });

  it('Past groups by status, newest first; Active goes back to the due windows', async () => {
    const page = await mount(() => ({ open: 3, past: 1 }));
    try {
      page
        .view()
        .setFacets({ status: ['in-progress', 'in-review', 'not-started'] });
      fireEvent.click(
        document.querySelector<HTMLInputElement>('input[value="past"]')!
      );
      expect([...(page.view().state.facets.status ?? [])].sort()).toEqual([
        'canceled',
        'completed',
      ]);
      expect(page.view().state.groupBy).toBe('status');
      expect(page.view().state.sort[0]?.id).toBe('updated_at');
      expect(document.querySelector('[data-quew-status-filter]')).toBeNull();
      fireEvent.click(
        document.querySelector<HTMLInputElement>('input[value="active"]')!
      );
      expect(page.view().state.groupBy).toBe('due_window');
      expect(page.view().state.sort[0]?.id).toBe('due_date_earliest');
    } finally {
      page.close();
    }
  });
});

describe('an empty Active list', () => {
  it('points at Past only when Past has work', async () => {
    const withPast = await mount(() => ({ open: 0, past: 2 }), { list: true });
    try {
      withPast
        .view()
        .setFacets({ status: ['in-progress', 'in-review', 'not-started'] });
      expect(await screen.findByText('No open tasks.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Open Past' })).toBeTruthy();
    } finally {
      withPast.close();
    }
    const noPast = await mount(() => ({ open: 0, past: 0 }), { list: true });
    try {
      noPast
        .view()
        .setFacets({ status: ['in-progress', 'in-review', 'not-started'] });
      expect(await screen.findByText('No open tasks.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Open Past' })).toBeNull();
      // The tabs stay above the empty list.
      expect(document.querySelector('[data-quew-scope]')).toBeTruthy();
    } finally {
      noPast.close();
    }
  });
});
