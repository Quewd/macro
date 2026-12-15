import { useCalendarPreferences } from '@app/features/calendar/utils/preferences';
import {
  resolveEntityActionViewContext,
  toSingleEntityActionListState,
} from '@app/features/next-soup/actions';
import { openEntityInSplitFromUnifiedList } from '@app/features/next-soup/utils';
import { SoupEntityContextMenu } from '@app/features/soup';
import { formatLocale } from '@app/lib/i18n';
import { useGlobalNotificationSource } from '@components/app/GlobalAppState';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { fireAndForget } from '@core/util/fireAndForget';
import type { TaskEntityWithProperties } from '@entity/types/entity';
import { markRowNotificationsSeenOnOpen } from '@notifications/mark-row-seen';
import { useWholeDayDates } from '@property/utils/whole-day';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
} from 'solid-js';
import type { TaskCalendarPeriod } from './core/task-calendar';
import {
  type TaskCalendarItem,
  toTaskCalendarItem,
} from './queries/task-calendar';
import { useTasksView } from './tasks-view-context';
import { TaskCalendarView } from './views/task-calendar-view';

/**
 * The Calendar layout: the host's filtered tasks on their due days. It reads
 * the same rows as the board and the timeline, and every page of them, since
 * a day can hold a task from any page.
 */
export function TasksCalendar(props: {
  ref?: (element: HTMLDivElement) => void;
}) {
  const context = useTasksView();
  const { source, state, setState, openTask, calendar } = context;
  const panel = useSplitPanelOrThrow();
  const notificationSource = useGlobalNotificationSource();
  const wholeDays = useWholeDayDates();
  const [preferences] = useCalendarPreferences();
  const [anchor, setAnchor] = createSignal(calendar().today);

  const rows = () => (source.boardRows ?? source.items)();
  const entities = createMemo(() => {
    const result = new Map<string, TaskEntityWithProperties>();
    for (const row of rows()) {
      if (row.kind === 'entity') result.set(row.entity.id, row.entity);
    }
    return result;
  });
  const tasks = createMemo<TaskCalendarItem[]>(() =>
    [...entities().values()].map((entity) =>
      toTaskCalendarItem(entity, {
        timeZone: calendar().timeZone,
        wholeDays: wholeDays(),
        calendar: calendar(),
      })
    )
  );

  // Page after page until every task is in: a day can hold a task from any
  // page. A page that fails stops the chain until Try again.
  const requested = new Set<string>();
  const [loadFailed, setLoadFailed] = createSignal(false);
  createEffect(
    on([rows, () => entities().size], ([current, count]) => {
      const more = current.find((row) => row.kind === 'load-more');
      if (!more) return;
      const key = `${more.groupId ?? ''}:${count}`;
      if (requested.has(key)) return;
      requested.add(key);
      const load =
        more.groupId === undefined
          ? source.loadMore?.()
          : source.loadMoreGroup(more.groupId);
      Promise.resolve(load).catch(() => setLoadFailed(true));
    })
  );
  const error = () => source.error?.() ?? undefined;
  const loading = () =>
    (source.boardLoading?.() ?? source.isLoading?.() ?? false) &&
    !tasks().length;
  const retry = () => {
    requested.clear();
    setLoadFailed(false);
    fireAndForget(source.refresh?.(), 'tasks-view');
  };

  const viewContext = () =>
    resolveEntityActionViewContext({
      activeListView: panel.handle.content().id,
      activeTab: state.tab,
    });
  const onOpen = (task: TaskCalendarItem, event: MouseEvent) => {
    const opened = openTask(
      { id: task.id, fallbackName: task.title },
      { event }
    );
    if (opened) return;
    const entity = entities().get(task.id);
    if (!entity) return;
    markRowNotificationsSeenOnOpen(entity, notificationSource);
    fireAndForget(
      openEntityInSplitFromUnifiedList(entity, {
        splitHandle: panel.handle,
        referredFrom: 'tasks',
        openInNewSplit:
          event.shiftKey || event.metaKey || event.ctrlKey || event.altKey,
      }),
      'open-entity-in-split'
    );
  };
  const renderTask = (
    task: Accessor<TaskCalendarItem>,
    content: JSX.Element
  ) => {
    const entity = () => entities().get(task().id);
    return (
      <SoupEntityContextMenu
        as="div"
        entity={entity() as TaskEntityWithProperties}
        list={toSingleEntityActionListState(
          entity as Accessor<TaskEntityWithProperties>
        )}
        selectedEntities={() => []}
        viewContext={viewContext()}
      >
        {content}
      </SoupEntityContextMenu>
    );
  };

  return (
    <TaskCalendarView
      ref={props.ref}
      tasks={tasks()}
      period={state.calendarPeriod ?? 'month'}
      onPeriodChange={(period: TaskCalendarPeriod) =>
        setState('calendarPeriod', period)
      }
      anchor={anchor()}
      onAnchorChange={setAnchor}
      today={calendar().today}
      weekStartsOn={preferences.weekStartsOn}
      locale={formatLocale()}
      loading={loading()}
      failed={(!!error() || loadFailed()) && !tasks().length}
      stale={(!!error() || loadFailed()) && tasks().length > 0}
      onRetry={retry}
      onOpen={onOpen}
      renderTask={renderTask}
    />
  );
}
