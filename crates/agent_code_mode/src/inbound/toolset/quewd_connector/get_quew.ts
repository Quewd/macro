// get_quew: a summary of your open tasks: how many, late, and the first 20.
type Input = Record<string, never>;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  void input;
  const now = Date.now();
  const rows = await macro.tasks.list({ open: true, maxItems: 500 });
  const late = rows.filter((row) => row.dueDate && Date.parse(row.dueDate) < now);
  const items = [...rows]
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
    .slice(0, 20)
    .map((row) => ({
      kind: 'task',
      id: row.task.id,
      title: row.name,
      state: row.status ?? null,
      dueAt: row.dueDate ?? null,
      late: Boolean(row.dueDate && Date.parse(row.dueDate) < now),
      url: row.task.webUrl(),
    }));
  return {
    data: {
      open: rows.length,
      late: late.length,
      items,
      note: 'Orders and generations are not in Quewd V2 yet; this Quew lists tasks.',
    },
  };
}
