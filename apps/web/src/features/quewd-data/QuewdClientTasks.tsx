import { formatLocale, t } from '@app/lib/i18n';
import { Button } from '@ui';
import { For, type JSX, Show } from 'solid-js';
import {
  type QuewdClient,
  type QuewdTaskScope,
  type QuewdTaskSlice,
  quewdClientTaskRows,
} from './model';
import { useQuewdItems } from './queries';

function isLate(deadline: string | undefined) {
  if (!deadline) return false;
  const time = Date.parse(deadline);
  return Number.isFinite(time) && time < Date.now();
}

function formatDeadline(deadline: string) {
  const time = Date.parse(deadline);
  if (!Number.isFinite(time)) return deadline;
  return new Intl.DateTimeFormat(formatLocale(), {
    month: 'short',
    day: 'numeric',
  }).format(time);
}

/**
 * A Quewd client's tasks, read from Quewd, in Quew's list: the tab and slice
 * picked above (Active never lists finished work), under `start` (legacy's
 * tabs), which scrolls with the rows under the phone's floating header.
 */
export function QuewdClientTasks(props: {
  client: QuewdClient;
  scope: QuewdTaskScope;
  slice: QuewdTaskSlice;
  start?: JSX.Element;
  /** Legacy's pointer from an empty Active to Past, when Past has work. */
  onOpenPast?: () => void;
}) {
  const tasks = useQuewdItems('task');
  const rows = () =>
    quewdClientTaskRows(
      tasks.items(),
      props.client.id,
      props.scope,
      props.scope === 'active' ? props.slice : 'all'
    );
  const hasPast = () =>
    quewdClientTaskRows(tasks.items(), props.client.id, 'past').length > 0;
  const emptyText = () =>
    props.scope === 'past'
      ? t('tasks.quewNoPast')
      : props.slice === 'all'
        ? t('tasks.quewNoOpen')
        : t('tasks.quewNoMatch');
  return (
    <div
      class="flex h-full flex-col overflow-y-auto"
      data-quewd-client-tasks=""
    >
      <div
        aria-hidden="true"
        class="h-0 touch:h-(--mobile-content-inset-top)"
      />
      {props.start}
      <Show
        when={tasks.ready()}
        fallback={
          <p role="status" class="px-4 py-3 text-sm text-ink-muted">
            {tasks.error()
              ? t('viewMenus.quewdTasksFailed')
              : t('viewMenus.quewdTasksLoading')}
          </p>
        }
      >
        <Show
          when={rows().length > 0}
          fallback={
            <div class="flex flex-col items-center gap-3 px-4 py-6 text-sm text-ink-muted">
              <p>{emptyText()}</p>
              <Show
                when={
                  props.onOpenPast &&
                  props.scope === 'active' &&
                  props.slice === 'all' &&
                  hasPast()
                }
              >
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => props.onOpenPast?.()}
                >
                  {t('tasks.quewOpenPast')}
                </Button>
              </Show>
            </div>
          }
        >
          <ul class="flex flex-col">
            <For each={rows()}>
              {(task) => (
                <li
                  class="flex h-10 items-center gap-3 border-b border-edge-divider px-4 text-sm"
                  data-quewd-task={task.id}
                >
                  <Show when={task.number}>
                    {(number) => (
                      <span class="w-12 shrink-0 text-ink-subtle tabular-nums">
                        {t('viewMenus.quewdTaskNumber', { number: number() })}
                      </span>
                    )}
                  </Show>
                  <span class="min-w-0 flex-1 truncate text-ink">
                    {task.title}
                  </span>
                  <Show when={task.stage}>
                    <span class="shrink-0 text-ink-muted">{task.stage}</span>
                  </Show>
                  <Show when={task.deadline}>
                    {(deadline) => (
                      <span
                        class="shrink-0 tabular-nums"
                        classList={{
                          'text-failure': isLate(deadline()),
                          'text-ink-muted': !isLate(deadline()),
                        }}
                      >
                        {isLate(deadline())
                          ? t('viewMenus.quewdTaskLate')
                          : formatDeadline(deadline())}
                      </span>
                    )}
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
    </div>
  );
}
