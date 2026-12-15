import 'fake-indexeddb/auto';
import {
  createMemoryHistory,
  createMemoryPaneStore,
  createSplitRouter,
} from '@app/lib/split-router';
import { SplitRouterProvider } from '@app/lib/split-router/solid/context';
import { PaneScope } from '@app/lib/split-router/solid/pane-scope';
import { taskDetailRoute, tasksSplitRoute } from '@app/routes/routes';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { createRoot, type JSX } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { TasksMobileControls } from './components/TasksMobileControls';
import {
  type TasksViewContext,
  TasksViewProvider,
  useTasksView,
} from './tasks-view-context';

// A phone: touch mode, with the production provider, router, URL sync and
// header controls. Only app services and decorative header parts are stubbed.
vi.mock('@core/mobile/isTouchDevice', () => ({ isTouchDevice: () => true }));
vi.mock('@property/tags/drop-deleted-tags', () => ({
  useDropDeletedTags: () => {},
}));
vi.mock('@service-storage/websocket', () => ({
  storageWS: { reconnectIfDisconnected: vi.fn() },
  createWebSocketJob: vi.fn(),
}));
vi.mock('@service-connection/websocket', () => ({
  ws: { addEventListener: vi.fn(), send: vi.fn() },
  state: () => 'closed',
  createConnectionBlockWebsocketEffect: vi.fn(),
  createConnectionWebsocketEffect: vi.fn(),
}));
vi.mock('@components/app/split-layout/layoutUtils', () => ({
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
vi.mock('@core/context/user', () => ({ useUserId: () => () => 'viewer' }));
vi.mock('@app/lib/analytics/posthog', () => ({
  useFeatureFlag: () => () => ({ enabled: true }),
}));
vi.mock('@property/hooks/useStartDateEnabled', () => ({
  useStartDatesOff: () => () => false,
}));
vi.mock('@property/tags/tag-sets-context', () => ({
  useTagSets: () => () => [],
  useTagSetsReady: () => () => true,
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
vi.mock('./components/TasksFilterDrawer', () => ({
  TasksFilterDrawer: () => null,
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

async function openPhone(path: string) {
  const phone = createPhoneRouter(path);
  await phone.router.ready;
  const pane = phone.router.panes()[0]!;
  let view!: TasksViewContext;
  const Capture = () => {
    view = useTasksView();
    return <TasksMobileControls />;
  };
  const { unmount } = render(() => (
    <SplitRouterProvider router={phone.router}>
      <PaneScope pane={pane}>
        <TasksViewProvider
          sourceFactory={() => ({
            items: () => [],
            isLoading: () => false,
            isFetching: () => false,
            isLoadingMore: () => false,
            error: () => undefined,
            refresh: async () => {},
            hasMore: () => false,
            loadMore: async () => {},
            loadMoreGroup: async () => {},
            sortsSearchResults: false,
          })}
        >
          <Capture />
        </TasksViewProvider>
      </PaneScope>
    </SplitRouterProvider>
  ));
  await phone.router.settled();
  return {
    ...phone,
    view: () => view,
    close: () => {
      unmount();
      phone.router.dispose();
      phone.dispose();
    },
  };
}

describe('Calendar on a phone', () => {
  it('opens when Calendar is tapped, and is still there after a reload', async () => {
    const first = await openPhone('/tasks');
    try {
      expect(first.view().state.layout).toBe('list');
      fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));
      await first.router.settled();
      expect(first.view().state.layout).toBe('calendar');
      // The one toggle now offers the way back.
      expect(screen.getByRole('button', { name: 'List' })).toBeTruthy();
      const reloadPath =
        first.history.read().path + first.history.read().search;
      expect(reloadPath).toContain('layout=calendar');

      first.close();
      const second = await openPhone(reloadPath);
      try {
        expect(second.view().state.layout).toBe('calendar');
      } finally {
        second.close();
      }
    } finally {
      first.close();
    }
  });
});
