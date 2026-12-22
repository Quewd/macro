// The Calendar layout over synthetic tasks; no backend, no sign-in.
// ?tz=<IANA zone>&period=month|week&anchor=yyyy-MM-dd&today=yyyy-MM-dd&weekStart=0|1
import '@app/index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import type { TaskCalendarPeriod } from '../core/task-calendar';
import { addDaysToKey, taskDueDayKey } from '../core/task-calendar';
import type { TaskCalendarItem } from '../queries/task-calendar';
import { TaskCalendarView } from '../views/task-calendar-view';

const query = new URLSearchParams(location.search);
const TZ = query.get('tz') ?? 'America/Los_Angeles';
const TODAY = query.get('today') ?? '2026-03-10';
document.documentElement.classList.add('dark');

// Stored due dates, read the way the app reads them (whole days on).
const stored: {
  id: string;
  title: string;
  value?: string;
  hasTime?: boolean;
  closed?: boolean;
  overdue?: boolean;
}[] = [
  {
    id: 'whole-mar-1',
    title: 'Date only, Mar 1',
    value: '2026-03-01T00:00:00.000Z',
  },
  {
    id: 'timed-mar-1',
    title: 'Timed 03:30 UTC Mar 1 (Feb 28 in Los Angeles)',
    value: '2026-03-01T03:30:00.000Z',
    hasTime: true,
  },
  {
    id: 'feb-28',
    title: 'Date only, Feb 28',
    value: '2026-02-28T00:00:00.000Z',
  },
  {
    id: 'mar-31',
    title: 'Date only, Mar 31 (month end)',
    value: '2026-03-31T00:00:00.000Z',
  },
  { id: 'apr-1', title: 'Date only, Apr 1', value: '2026-04-01T00:00:00.000Z' },
  {
    id: 'overdue',
    title: 'Overdue open task',
    value: '2026-03-03T00:00:00.000Z',
    overdue: true,
  },
  {
    id: 'done',
    title: 'Completed task',
    value: '2026-03-04T00:00:00.000Z',
    closed: true,
  },
  ...Array.from({ length: 9 }, (_, index) => ({
    id: `busy-${index}`,
    title: `Busy day task ${index + 1}`,
    value: '2026-03-10T00:00:00.000Z',
  })),
  {
    id: 'a-long-title',
    title:
      'A very long task title that has to be cut short instead of widening its day',
    value: '2026-03-12T00:00:00.000Z',
  },
  ...Array.from({ length: 4 }, (_, index) => ({
    id: `undated-${index}`,
    title: `No due date ${index + 1}`,
  })),
];

const tasks: TaskCalendarItem[] = stored.map((task) => ({
  id: task.id,
  title: task.title,
  dayKey: task.value
    ? taskDueDayKey(task.value, task.hasTime, TZ, true)
    : undefined,
  due: task.value ? Date.parse(task.value) : undefined,
  closed: !!task.closed,
  canceled: false,
  overdue: !!task.overdue,
}));

function Fixture() {
  const [period, setPeriod] = createSignal<TaskCalendarPeriod>(
    query.get('period') === 'week' ? 'week' : 'month'
  );
  const [anchor, setAnchor] = createSignal(query.get('anchor') ?? TODAY);
  const [opened, setOpened] = createSignal('');
  void addDaysToKey;
  return (
    <div class="flex size-full flex-col bg-page text-ink">
      <div class="min-h-0 flex-1">
        <TaskCalendarView
          tasks={tasks}
          period={period()}
          onPeriodChange={setPeriod}
          anchor={anchor()}
          onAnchorChange={setAnchor}
          today={TODAY}
          weekStartsOn={query.get('weekStart') === '1' ? 1 : 0}
          locale="en-US"
          onOpen={(task) => setOpened(task.id)}
        />
      </div>
      <output data-opened class="sr-only">
        {opened()}
      </output>
    </div>
  );
}

render(() => <Fixture />, document.getElementById('root') as HTMLElement);
