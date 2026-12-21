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
import { TasksControls, TasksControlsMenu } from './components/TasksControls';
import {
  type TasksViewContext,
  TasksViewProvider,
  useTasksView,
} from './tasks-view-context';

// Must not break (Eric 12-20, "no High/Medium/Low"): the REAL task Sort
// menus, mounted in the production provider and router, never offer Priority:
// the phone Task list controls sheet and the desktop sliders Sort submenu.
// A ?sort=priority link opens on Due soonest. App services are stubbed.
const touch = { on: true };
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
    return (
      <>
        <TasksControls />
        {touch.on ? null : <TasksControlsMenu />}
      </>
    );
  };
  const { unmount } = render(() => (
    <QueryClientProvider client={queryClient}>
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
    </QueryClientProvider>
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

describe('task Sort menus offer no Priority', () => {
  it('phone: the Task list controls sheet', async () => {
    touch.on = true;
    const phone = await openPhone('/tasks?sort=priority');
    try {
      expect(phone.view().state.sort[0]?.id).toBe('due_date_earliest');
      fireEvent.click(
        screen.getByRole('button', { name: 'Open task filters' })
      );
      const sort = await screen.findByRole('radiogroup', { name: 'Sort' });
      expect(sort.textContent).toContain('Due soonest');
      expect(sort.textContent).toContain('Status');
      expect(sort.textContent).not.toContain('Priority');
    } finally {
      phone.close();
    }
  });

  it('desktop: the sliders Sort submenu and the View options menu', async () => {
    touch.on = false;
    const desk = await openPhone('/tasks?sort=priority');
    try {
      expect(desk.view().state.sort[0]?.id).toBe('due_date_earliest');
      const open = (el: HTMLElement) => {
        el.focus();
        fireEvent.keyDown(el, { key: 'ArrowDown' });
      };
      const radios = () =>
        screen
          .queryAllByRole('menuitemradio')
          .map((item) => item.textContent ?? '')
          .join('|');
      // The tasks page's sliders (PageControlsMenu): Sort submenu.
      const sliders = document.querySelector<HTMLElement>(
        '[data-page-controls-menu]'
      );
      expect(sliders).toBeTruthy();
      open(sliders!);
      const sortRow = await screen.findByRole('menuitem', { name: /Sort/ });
      sortRow.focus();
      fireEvent.keyDown(sortRow, { key: 'ArrowRight' });
      await screen.findByRole('menuitemradio', { name: /Due soonest/ });
      expect(radios()).toContain('Status');
      expect(radios()).not.toContain('Priority');
      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: 'Escape',
      });
      // The View options dropdown (TasksControls on a desktop list, as in
      // projects): its Sort group. Not the page sliders, which carry
      // data-page-controls-menu.
      const viewOptions = screen
        .getAllByRole('button', { name: 'View options' })
        .find((button) => !button.hasAttribute('data-page-controls-menu'));
      expect(viewOptions).toBeTruthy();
      open(viewOptions!);
      await screen.findByRole('menuitemradio', { name: /Due soonest/ });
      expect(radios()).toContain('Status');
      expect(radios()).not.toContain('Priority');
    } finally {
      desk.close();
      touch.on = true;
    }
  });
});
