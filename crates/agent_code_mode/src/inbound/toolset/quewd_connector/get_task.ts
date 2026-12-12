// get_task: one task in full.
type Input = { taskId: string };

const STATUS = '00000001-0000-0000-0000-000000000002';
const DUE = '00000001-0000-0000-0000-000000000004';
const ASSIGNEES = '00000001-0000-0000-0000-000000000001';

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const task = macro.tasks.byId(input.taskId);
  const [title, description, priority, properties] = await Promise.all([
    task.name(),
    task.content(),
    task.priority(),
    task.properties(),
  ]);
  const value = (id: string) => properties.find((p) => p.definition.id === id)?.value ?? null;
  const [row] = (await macro.tasks.list({ maxItems: 500 })).filter((r) => r.task.id === task.id);
  return {
    data: {
      id: task.id,
      title,
      description,
      stageId: row?.status ?? null,
      priority: priority ?? null,
      deadline: row?.dueDate ?? null,
      assigneeIds: row ? row.assignees.map((user) => user.id) : null,
      properties: { status: value(STATUS), deadline: value(DUE), assignees: value(ASSIGNEES) },
      url: task.webUrl(),
    },
  };
}
