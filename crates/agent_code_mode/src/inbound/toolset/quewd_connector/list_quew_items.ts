// list_quew_items: your Quew (open queue or history), filtered or searched.
// As before, filters apply to the queue; DELIVERED there reads finished work.
type Input = {
  view: 'queue' | 'history';
  filter?: 'TO_DO' | 'LATE' | 'REVISION' | 'INCOMPLETE' | 'DELIVERED';
  search?: string;
  cursor?: string;
  limit: number;
};

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const now = Date.now();
  const isLate = (due?: string) => Boolean(due && Date.parse(due) < now);
  const term = input.search?.trim().toLowerCase();
  const filter = input.view === 'queue' ? input.filter : undefined;
  const all = await macro.tasks.list({ maxItems: TASK_PAGE });
  const rows = all
    .filter((row) => (filter === 'DELIVERED' ? row.status === 'completed' : (input.view === 'history') === isDone(row.status)))
    .filter((row) => {
      switch (filter) {
        case 'TO_DO':
          return row.status === 'not_started' || row.status === undefined;
        case 'LATE':
          return isLate(row.dueDate);
        case 'REVISION':
          return row.status === 'in_review';
        case 'INCOMPLETE':
          return row.status === 'in_progress';
        default:
          return true;
      }
    })
    .filter((row) => !term || row.name.toLowerCase().includes(term));
  const start = Math.max(0, Number(input.cursor ?? 0) || 0);
  const items = rows.slice(start, start + input.limit).map((row) => ({
    kind: 'task',
    id: row.task.id,
    title: row.name,
    state: row.status ?? null,
    dueAt: row.dueDate ?? null,
    late: isLate(row.dueDate),
    url: row.task.webUrl(),
  }));
  const next = start + input.limit;
  return { data: { items, nextCursor: next < rows.length ? String(next) : null, ...truncation(all.length, TASK_PAGE, 'tasks') } };
}
