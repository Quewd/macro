import 'fake-indexeddb/auto';
import {
  createMemoryHistory,
  createMemoryPaneStore,
  createSplitRouter,
} from '@app/lib/split-router';
import { SplitRouterProvider } from '@app/lib/split-router/solid/context';
import { PaneScope } from '@app/lib/split-router/solid/pane-scope';
import { taskDetailRoute, tasksSplitRoute } from '@app/routes/routes';
import { PROPERTY_OPTION_IDS, SYSTEM_PROPERTY_IDS } from '@property/constants';
import type { Property } from '@property/types';
import { queryClient } from '@queries/client';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { QueryClientProvider } from '@tanstack/solid-query';
import { createRoot, type JSX } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { TasksControls, TasksControlsMenu } from './components/TasksControls';
import type { TaskBoardData } from './context/task-board';
import type { TaskBoardTask } from './core/task-board';
import {
  type TasksViewContext,
  TasksViewProvider,
  useTasksView,
} from './tasks-view-context';
import { TaskBoardView } from './views/task-board-view';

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
  ws: {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    send: vi.fn(),
  },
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

async function openPhone(path: string, content?: () => JSX.Element) {
  const phone = createPhoneRouter(path);
  await phone.router.ready;
  const pane = phone.router.panes()[0]!;
  let view!: TasksViewContext;
  const Capture = () => {
    view = useTasksView();
    if (content) return content();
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

// A board card, mounted in the production provider: it carries a stored
// Urgent priority, yet shows no Priority pill (set or empty), while its Due
// date still shows.
describe('a task board card shows no priority', () => {
  it('renders the card with its due date and no Priority control', async () => {
    touch.on = false;
    const task: TaskBoardTask = {
      id: 'task',
      name: 'Card task',
      statusId: PROPERTY_OPTION_IDS.STATUS.NOT_STARTED,
      priorityId: PROPERTY_OPTION_IDS.PRIORITY.URGENT,
      assigneeIds: [],
      projectIds: [],
      dueDate: '2026-12-24T00:00:00.000Z',
    };
    const property = (
      propertyDefinitionId: string,
      displayName: string,
      valueType: Property['valueType'],
      value: unknown
    ) =>
      ({
        propertyId: `${displayName}-assignment`,
        propertyDefinitionId,
        displayName,
        valueType,
        value,
        isMultiSelect: false,
      }) as Property;
    const properties: Record<string, Property> = {
      [SYSTEM_PROPERTY_IDS.STATUS]: property(
        SYSTEM_PROPERTY_IDS.STATUS,
        'Status',
        'SELECT_STRING',
        [PROPERTY_OPTION_IDS.STATUS.NOT_STARTED]
      ),
      [SYSTEM_PROPERTY_IDS.PRIORITY]: property(
        SYSTEM_PROPERTY_IDS.PRIORITY,
        'Priority',
        'SELECT_STRING',
        [PROPERTY_OPTION_IDS.PRIORITY.URGENT]
      ),
      [SYSTEM_PROPERTY_IDS.DUE_DATE]: property(
        SYSTEM_PROPERTY_IDS.DUE_DATE,
        'Due date',
        'DATE',
        task.dueDate
      ),
    };
    const data: TaskBoardData = {
      columns: () => [
        {
          id: 'not-started',
          label: 'Not started',
          tasks: [task],
          count: 1,
          hasMore: false,
          loadingMore: false,
        },
      ],
      hiddenColumnCount: () => 0,
      task: (id) => (id === task.id ? task : undefined),
      createAssigneeName: () => () => undefined,
      actions: {
        canEditTask: () => true,
        canMoveTo: () => true,
        save: async () => {},
      },
      property: (_taskId, propertyId) => properties[propertyId],
      canEditProperty: () => true,
      saveProperty: async () => {},
      definitionError: () => false,
      retryDefinitions: async () => {},
      startDatesEnabled: () => false,
    };
    // jsdom lays nothing out: give elements a desktop size so the board's
    // lane virtualizer mounts its lane.
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 1200, 800));
    const sizes = (['offsetWidth', 'clientWidth'] as const).map((key) =>
      vi.spyOn(HTMLElement.prototype, key, 'get').mockReturnValue(1200)
    );
    const heights = (['offsetHeight', 'clientHeight'] as const).map((key) =>
      vi.spyOn(HTMLElement.prototype, key, 'get').mockReturnValue(800)
    );
    const desk = await openPhone('/tasks?layout=board&groupBy=status', () => (
      <TaskBoardView
        data={data}
        onOpen={() => {}}
        renderCard={(_task, content) => content}
      />
    ));
    try {
      await screen.findByText('Card task');
      expect(screen.getAllByLabelText('Due date').length).toBeGreaterThan(0);
      expect(screen.queryAllByLabelText('Priority')).toEqual([]);
    } finally {
      desk.close();
      touch.on = true;
      rect.mockRestore();
      for (const spy of [...sizes, ...heights]) spy.mockRestore();
    }
  });
});
