import { t } from '@app/lib/i18n';
import { TaskStatusIcon } from '@core/component/TaskStatusIcon';
import CaretLeftIcon from '@icon/system/regular/caret-left.svg';
import CaretRightIcon from '@icon/system/regular/caret-right.svg';
import { Button, cn } from '@ui';
import { LoadingIcon as SpinnerIcon } from '@ui/icons';
import {
  type Accessor,
  createMemo,
  createSignal,
  For,
  type JSX,
  Match,
  Show,
  Switch,
} from 'solid-js';
import {
  limitDayTasks,
  periodDays,
  periodTitle,
  placeTasksByDay,
  shiftAnchor,
  type TaskCalendarPeriod,
  type TaskCalendarWeekStart,
} from '../core/task-calendar';
import type { TaskCalendarItem } from '../queries/task-calendar';

/** Tasks a day shows before "N more"; a week's days are taller. */
const VISIBLE_PER_DAY: Record<TaskCalendarPeriod, number> = {
  month: 3,
  week: 8,
};

const dayOfMonth = (key: string) => String(Number(key.slice(8, 10)));
const utcMs = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

function dayLabel(key: string, locale: string | undefined, long = false) {
  return new Intl.DateTimeFormat(locale, {
    weekday: long ? 'long' : 'short',
    month: long ? 'long' : undefined,
    day: long ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(utcMs(key));
}

/**
 * Tasks on a month or week grid by due day. It holds no task data of its own:
 * the host passes the filtered tasks and opens them.
 */
export function TaskCalendarView(props: {
  tasks: readonly TaskCalendarItem[];
  period: TaskCalendarPeriod;
  onPeriodChange: (period: TaskCalendarPeriod) => void;
  /** Any day inside the period shown. */
  anchor: string;
  onAnchorChange: (anchor: string) => void;
  today: string;
  weekStartsOn: TaskCalendarWeekStart;
  locale?: string;
  loading?: boolean;
  /** The first read failed and nothing is loaded. */
  failed?: boolean;
  /** A later read failed; the last loaded tasks stay. */
  stale?: boolean;
  onRetry?: () => void;
  onOpen: (task: TaskCalendarItem, event: MouseEvent) => void;
  /** Wraps a task's chip, such as in the host's context menu. */
  renderTask?: (
    task: Accessor<TaskCalendarItem>,
    content: JSX.Element
  ) => JSX.Element;
  ref?: (element: HTMLDivElement) => void;
}) {
  const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = createSignal<string>();
  const [undatedOpen, setUndatedOpen] = createSignal(false);

  const placed = createMemo(() => placeTasksByDay(props.tasks));
  const grid = createMemo(() =>
    periodDays(props.anchor, props.period, props.weekStartsOn)
  );
  const anchorMonth = () => props.anchor.slice(0, 7);
  const periodWord = () =>
    props.period === 'month'
      ? t('viewMenus.calendarMonth').toLowerCase()
      : t('viewMenus.calendarWeek').toLowerCase();
  const weekdays = () => grid().days.slice(0, 7);
  // The phone month shows counts in its cells and the chosen day's tasks below.
  const selectedDay = () => {
    const day = selected();
    if (day && grid().days.includes(day)) return day;
    return grid().days.includes(props.today) ? props.today : grid().days[0];
  };

  const toggleExpanded = (day: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(day)) next.add(day);
      return next;
    });

  const chip = (task: Accessor<TaskCalendarItem>, wide = false) => {
    const content = (
      <button
        type="button"
        data-task-calendar-chip={task().id}
        data-overdue={task().overdue || undefined}
        title={task().title}
        class={cn(
          'flex min-h-6 w-full min-w-0 items-center gap-1.5 rounded border border-edge-muted bg-panel px-1.5 text-left text-xs text-ink outline-none not-touch:hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent',
          wide && 'min-h-9 text-sm touch:min-h-11',
          task().overdue && 'border-accent',
          task().closed && 'text-ink-muted',
          task().canceled && 'line-through'
        )}
        onClick={(event) => props.onOpen(task(), event)}
      >
        <TaskStatusIcon
          completed={task().closed}
          decorative
          class="size-3.5 shrink-0"
        />
        <span
          class={cn('min-w-0 flex-1 truncate', task().closed && 'line-through')}
        >
          {task().title}
        </span>
      </button>
    );
    return props.renderTask ? props.renderTask(task, content) : content;
  };

  const taskList = (
    tasks: () => readonly TaskCalendarItem[],
    wide = false
  ): JSX.Element => (
    <For each={tasks()}>
      {(task) => {
        const current = () => task;
        return <li class="min-w-0">{chip(current, wide)}</li>;
      }}
    </For>
  );

  const cell = (day: string) => {
    const tasks = () => placed().byDay.get(day) ?? [];
    const open = () => expanded().has(day);
    const split = () =>
      limitDayTasks(
        tasks(),
        open() ? Number.POSITIVE_INFINITY : VISIBLE_PER_DAY[props.period]
      );
    const outside = () =>
      props.period === 'month' && day.slice(0, 7) !== anchorMonth();
    const isToday = () => day === props.today;
    const monthView = () => props.period === 'month';
    return (
      <div
        role="gridcell"
        data-day={day}
        data-today={isToday() || undefined}
        data-outside={outside() || undefined}
        aria-label={t('viewMenus.calendarTasksOn', {
          day: dayLabel(day, props.locale, true),
        })}
        class={cn(
          'flex min-h-0 min-w-0 flex-col gap-1 border-b border-r border-edge-muted p-1',
          monthView() ? 'min-h-20 touch:min-h-14' : 'min-h-24 sm:min-h-0',
          outside() && 'bg-surface text-ink-extra-muted'
        )}
      >
        <button
          type="button"
          class={cn(
            'flex items-center gap-1 self-start rounded-full px-1.5 text-xs outline-none focus-visible:outline-2 focus-visible:outline-accent',
            isToday()
              ? 'bg-accent font-semibold text-surface'
              : 'text-ink-muted',
            outside() && 'text-ink-extra-muted',
            selectedDay() === day &&
              monthView() &&
              'sm:ring-0 ring-1 ring-accent'
          )}
          aria-pressed={selectedDay() === day}
          onClick={() => setSelected(day)}
        >
          <Show when={!monthView()}>
            <span class="sm:hidden">{dayLabel(day, props.locale)}</span>
          </Show>
          {dayOfMonth(day)}
        </button>
        <Show when={tasks().length}>
          <Show when={monthView()}>
            <span
              data-task-count={tasks().length}
              class="self-start rounded-full bg-accent-bg px-1.5 text-[10px] leading-4 text-accent sm:hidden"
            >
              {tasks().length}
            </span>
          </Show>
          <ul
            class={cn(
              'flex min-w-0 flex-col gap-0.5',
              monthView() && 'hidden sm:flex'
            )}
          >
            {taskList(() => split().shown)}
          </ul>
          <Show when={split().hidden > 0 || (open() && tasks().length > 0)}>
            <button
              type="button"
              data-task-calendar-more={day}
              class={cn(
                'self-start rounded px-1 text-xs text-accent outline-none focus-visible:outline-2 focus-visible:outline-accent',
                monthView() && 'hidden sm:block'
              )}
              aria-expanded={open()}
              onClick={() => toggleExpanded(day)}
            >
              {open() && split().hidden === 0
                ? t('viewMenus.calendarShowLess')
                : t('viewMenus.calendarMore', { count: split().hidden })}
            </button>
          </Show>
        </Show>
      </div>
    );
  };

  const undated = () => placed().undated;

  return (
    <div
      ref={props.ref}
      data-task-calendar={props.period}
      class="flex size-full min-h-0 min-w-0 flex-col touch:pt-(--mobile-content-inset-top)"
    >
      {/* Narrow (phone) toolbars give the title its own first row, so a long
          month name is never cut off. */}
      <div class="@container/calendar-toolbar flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
        <div class="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-md"
            aria-label={t('viewMenus.calendarPrevious', {
              period: periodWord(),
            })}
            onClick={() =>
              props.onAnchorChange(shiftAnchor(props.anchor, props.period, -1))
            }
          >
            <CaretLeftIcon class="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon-md"
            aria-label={t('viewMenus.calendarNext', { period: periodWord() })}
            onClick={() =>
              props.onAnchorChange(shiftAnchor(props.anchor, props.period, 1))
            }
          >
            <CaretRightIcon class="size-4" />
          </Button>
        </div>
        <h2
          class="min-w-0 flex-1 truncate text-sm font-medium text-ink @max-[24rem]/calendar-toolbar:order-first @max-[24rem]/calendar-toolbar:basis-full"
          aria-live="polite"
        >
          {periodTitle(
            props.anchor,
            props.period,
            props.weekStartsOn,
            props.locale
          )}
        </h2>
        <Button
          variant="ghost"
          size="md"
          onClick={() => {
            props.onAnchorChange(props.today);
            setSelected(props.today);
          }}
        >
          {t('viewMenus.calendarToday')}
        </Button>
        <div
          role="group"
          aria-label={t('viewMenus.layout')}
          class="flex items-center gap-0.5"
        >
          <For each={['month', 'week'] as const}>
            {(period) => (
              <Button
                variant="ghost"
                size="md"
                aria-pressed={props.period === period}
                class={cn(
                  props.period === period && 'bg-accent-bg text-accent'
                )}
                onClick={() => props.onPeriodChange(period)}
              >
                {period === 'month'
                  ? t('viewMenus.calendarMonth')
                  : t('viewMenus.calendarWeek')}
              </Button>
            )}
          </For>
        </div>
      </div>
      <Switch>
        <Match when={props.loading}>
          <div class="grid flex-1 place-items-center text-ink-muted">
            <SpinnerIcon
              aria-hidden={false}
              aria-label={t('viewMenus.calendarLoading')}
              class="size-5 animate-spin"
            />
          </div>
        </Match>
        <Match when={props.failed}>
          <div
            role="alert"
            class="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-ink-muted"
          >
            {t('viewMenus.calendarFailed')}
            <Button variant="ghost" onClick={() => props.onRetry?.()}>
              {t('viewMenus.calendarRetry')}
            </Button>
          </div>
        </Match>
        <Match when={true}>
          <Show when={props.stale}>
            <p role="status" class="px-3 pb-1 text-xs text-ink-muted">
              {t('viewMenus.calendarStale')}
            </p>
          </Show>
          <div class="flex min-h-0 flex-1 flex-col overflow-auto border-t border-l border-edge-muted">
            <div
              role="grid"
              aria-label={periodTitle(
                props.anchor,
                props.period,
                props.weekStartsOn,
                props.locale
              )}
              class="flex min-h-0 flex-1 flex-col"
            >
              <div
                role="row"
                class={cn(
                  'grid shrink-0 grid-cols-7',
                  props.period === 'week' && 'max-sm:hidden'
                )}
              >
                <For each={weekdays()}>
                  {(day) => (
                    <div
                      role="columnheader"
                      class="border-b border-r border-edge-muted px-2 py-1 text-xs text-ink-muted"
                    >
                      {dayLabel(day, props.locale)}
                    </div>
                  )}
                </For>
              </div>
              <For each={grid().weeks}>
                {(week) => (
                  <div
                    role="row"
                    class={cn(
                      'grid flex-1',
                      props.period === 'week'
                        ? 'grid-cols-1 sm:grid-cols-7'
                        : 'grid-cols-7'
                    )}
                  >
                    <For each={week}>{(day) => cell(day)}</For>
                  </div>
                )}
              </For>
            </div>
          </div>
          <Show when={props.period === 'month'}>
            <section
              data-task-calendar-day-panel={selectedDay()}
              aria-label={t('viewMenus.calendarTasksOn', {
                day: dayLabel(selectedDay(), props.locale, true),
              })}
              class="max-h-48 shrink-0 overflow-auto border-t border-edge-muted p-2 sm:hidden"
            >
              <h3 class="pb-1 text-xs font-medium text-ink-muted">
                {dayLabel(selectedDay(), props.locale, true)}
              </h3>
              <Show
                when={(placed().byDay.get(selectedDay()) ?? []).length}
                fallback={
                  <p class="text-xs text-ink-muted">
                    {t('viewMenus.calendarNoTasksOn', {
                      day: dayLabel(selectedDay(), props.locale, true),
                    })}
                  </p>
                }
              >
                <ul class="flex flex-col gap-1">
                  {taskList(
                    () => placed().byDay.get(selectedDay()) ?? [],
                    true
                  )}
                </ul>
              </Show>
            </section>
          </Show>
          <Show when={undated().length}>
            <section
              data-task-calendar-undated
              class="shrink-0 border-t border-edge-muted"
            >
              <button
                type="button"
                class="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-ink-muted outline-none focus-visible:outline-2 focus-visible:outline-accent"
                aria-expanded={undatedOpen()}
                onClick={() => setUndatedOpen((open) => !open)}
              >
                <span>{t('viewMenus.calendarNoDueDate')}</span>
                <span class="rounded-full bg-accent-bg px-1.5 text-[10px] leading-4 text-accent">
                  {undated().length}
                </span>
              </button>
              <Show when={undatedOpen()}>
                <ul class="grid max-h-40 grid-cols-1 gap-1 overflow-auto px-3 pb-2 sm:grid-cols-2 lg:grid-cols-3">
                  {taskList(undated)}
                </ul>
              </Show>
            </section>
          </Show>
        </Match>
      </Switch>
    </div>
  );
}
