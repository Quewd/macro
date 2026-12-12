// list_quew_items: your Quew (open queue or history), filtered or searched.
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
  const done = (status?: string) => status === 'completed' || status === 'canceled';
  const late = (due?: string) => Boolean(due && Date.parse(due) < now);
  const term = input.search?.trim().toLowerCase();
  const rows = (await macro.tasks.list({ maxItems: 500 }))
    // DELIVERED names finished work, so it reads it whichever view is asked.
    .filter((row) => input.filter === 'DELIVERED' || (input.view === 'history') === done(row.status))
    .filter((row) => {
      switch (input.filter) {
        case 'TO_DO':
          return row.status === 'not_started' || row.status === undefined;
        case 'LATE':
          return late(row.dueDate);
        case 'REVISION':
          return row.status === 'in_review';
        case 'INCOMPLETE':
          return row.status === 'in_progress';
        case 'DELIVERED':
          return row.status === 'completed';
        default:
          return true;
      }
    })
    .filter((row) => !term || row.name.toLowerCase().includes(term));
  const start = Number(input.cursor ?? 0) || 0;
  const items = rows.slice(start, start + input.limit).map((row) => ({
    kind: 'task',
    id: row.task.id,
    title: row.name,
    state: row.status ?? null,
    dueAt: row.dueDate ?? null,
    late: late(row.dueDate),
    url: row.task.webUrl(),
  }));
  const next = start + input.limit;
  return { data: { items, nextCursor: next < rows.length ? String(next) : null } };
}
