import { formatLocale, t } from '@app/lib/i18n';
import { For, Show } from 'solid-js';
import { type QuewdClient, tasksForClient } from './model';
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

/** A Quewd client's tasks, read from Quewd, in Quew's list. */
export function QuewdClientTasks(props: { client: QuewdClient }) {
  const tasks = useQuewdItems('task');
  const rows = () => tasksForClient(tasks.items(), props.client.id);
  return (
    <div
      class="flex h-full flex-col overflow-y-auto"
      data-quewd-client-tasks=""
    >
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
            <p class="px-4 py-3 text-sm text-ink-muted">
              {t('viewMenus.quewdTasksEmpty')}
            </p>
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
