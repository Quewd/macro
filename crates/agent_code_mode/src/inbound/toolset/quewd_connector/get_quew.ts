// get_quew: a summary of your open tasks: how many, late, and the first 20.
type Input = Record<string, never>;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  void input;
  const now = Date.now();
  const all = await macro.tasks.list({ maxItems: TASK_PAGE });
  const rows = all.filter((row) => !isDone(row.status));
  const isLate = (due?: string) => Boolean(due && Date.parse(due) < now);
  const items = [...rows]
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
    .slice(0, 20)
    .map((row) => ({
      kind: 'task',
      id: row.task.id,
      title: row.name,
      state: row.status ?? null,
      dueAt: row.dueDate ?? null,
      late: isLate(row.dueDate),
      url: row.task.webUrl(),
    }));
  const page = truncation(all.length, TASK_PAGE, 'tasks');
  return {
    data: {
      open: rows.length,
      late: rows.filter((row) => isLate(row.dueDate)).length,
      items,
      truncated: page.truncated,
      note: [
        'Orders and generations are not in Quewd V2 yet; this Quew lists tasks.',
        page.truncated ? `${page.note} Counts cover those only.` : null,
      ]
        .filter(Boolean)
        .join(' '),
    },
  };
}
