// Shared by every connector program; runs before it.

// System task properties and Status options, as the SDK's Task keeps them.
const STATUS_PROPERTY = '00000001-0000-0000-0000-000000000002';
const DUE_PROPERTY = '00000001-0000-0000-0000-000000000004';
const ASSIGNEES_PROPERTY = '00000001-0000-0000-0000-000000000001';
const STATUS_OPTIONS = {
  not_started: '00000001-0000-0000-0002-000000000001',
  in_progress: '00000001-0000-0000-0002-000000000002',
  in_review: '00000001-0000-0000-0002-000000000003',
  completed: '00000001-0000-0000-0002-000000000004',
  canceled: '00000001-0000-0000-0002-000000000005',
} as const;
type Stage = keyof typeof STATUS_OPTIONS;

// How many tasks a task listing reads; a full page means there may be more.
const TASK_PAGE = 500;
// How many SDK reads run at once.
const CONCURRENCY = 8;

const isDone = (status?: string) => status === 'completed' || status === 'canceled';

// `work` over `items`, at most CONCURRENCY at a time, results in order.
async function mapLimit<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, lane));
  return results;
}

// Drain an async listing into an array.
async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const all: T[] = [];
  for await (const item of items) all.push(item);
  return all;
}

const truncation = (count: number, page: number, what: string) =>
  count >= page
    ? { truncated: true, note: `Only the first ${page} ${what} were read; there may be more.` }
    : { truncated: false };

// V2 shows a task's comments to everyone who can open the task, and a task
// open to the team today can be shared tomorrow, so INTERNAL is always refused.
function refuseInternal(): never {
  throw new Error(
    'V2 has no internal-only comments; this would be visible to everyone on the task. Nothing was posted or changed. Use visibility CLIENT only if everyone who can open the task may read it.',
  );
}
