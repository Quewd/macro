// The card list's due-window headings over synthetic tasks: production
// window maths, labels and group header; the clock is fixed.
import '@app/index.css';
import '../components/task-list/quew-card.css';
import { AnalyticsContextProvider } from '@app/lib/analytics/analytics-context';
import { PosthogProvider } from '@app/lib/analytics/posthog';
import { UserContextProvider } from '@core/context/user';
import { queryClient } from '@queries/client';
import { QueryClientProvider } from '@tanstack/solid-query';
import { For } from 'solid-js';
import { render } from 'solid-js/web';
import { TaskGroupHeader } from '../components/task-list/TaskGroupHeader';
import {
  moveLateTasksToOverdue,
  TASK_DUE_WINDOWS,
  taskCardDueLine,
  taskDueWindow,
  taskDueWindowClock,
} from '../core/task-card-face';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 19, 14, 20);
const TODAY = new Date(Date.UTC(2026, 11, 19)).toISOString();
const CLOCK = taskDueWindowClock(NOW);
const TASKS: { name: string; due?: number }[] = [
  { name: 'Due in 2 hours', due: NOW + 2 * HOUR },
  { name: 'Due this morning', due: NOW - 3 * HOUR },
  { name: 'Due last week', due: NOW - 7 * 24 * HOUR },
  { name: 'Due in 4 days', due: NOW + 4 * 24 * HOUR },
  { name: 'Due yesterday', due: NOW - 24 * HOUR },
  { name: 'Due next month', due: NOW + 40 * 24 * HOUR },
  { name: 'Undated' },
];

type Task = (typeof TASKS)[number];
const windowOf = (task: Task) =>
  taskDueWindow(
    task.due === undefined ? undefined : new Date(task.due).toISOString(),
    TODAY,
    CLOCK
  );
// Server buckets first, then the client move of passed timed tasks.
const GROUPS = moveLateTasksToOverdue(
  TASK_DUE_WINDOWS.map((bucket) => ({
    id: bucket.id,
    label: bucket.label,
    entities: TASKS.filter((task) => windowOf(task) === bucket.id),
  })),
  (task: Task) => task.due !== undefined && task.due <= NOW,
  () => ({ id: 'overdue', label: 'Overdue', entities: [] as Task[] })
);

function Fixture() {
  return (
    <main class="mx-auto max-w-[640px] text-ink">
      <div class="quew-card-list" role="grid" aria-label="Tasks by due window">
        <For each={GROUPS}>
          {(bucket) => {
            const items = bucket.entities;
            return (
              <section aria-label={bucket.label}>
                <TaskGroupHeader
                  row={{
                    kind: 'group-header',
                    id: `group-${bucket.id}`,
                    groupId: bucket.id,
                    label: bucket.label,
                    count: items.length,
                  }}
                  groupBy="due_window"
                  cards
                  expanded
                  focused={false}
                  columnCount={1}
                  onFocus={() => {}}
                  onToggle={() => {}}
                />
                <For each={items}>
                  {(task) => (
                    <div role="row" class="px-5 py-3 text-sm">
                      <span role="gridcell">{task.name}</span>{' '}
                      <span role="gridcell">
                        {
                          taskCardDueLine({
                            status: 'not_started',
                            deadline: task.due ?? null,
                            now: NOW,
                            todayStart: Date.parse(TODAY),
                          }).text
                        }
                      </span>
                    </div>
                  )}
                </For>
              </section>
            );
          }}
        </For>
      </div>
    </main>
  );
}

render(
  () => (
    <QueryClientProvider client={queryClient}>
      <AnalyticsContextProvider>
        <PosthogProvider>
          <UserContextProvider>
            <Fixture />
          </UserContextProvider>
        </PosthogProvider>
      </AnalyticsContextProvider>
    </QueryClientProvider>
  ),
  document.getElementById('root')!
);
