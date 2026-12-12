// get_task: one task in full, its stage, deadline and assignees read from
// its own properties.
type Input = { taskId: string };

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
  const status = value(STATUS_PROPERTY);
  const selected = status?.type === 'SelectOption' ? status.value : [];
  const stageId =
    (Object.entries(STATUS_OPTIONS) as [Stage, string][]).find(([, option]) => selected.includes(option))?.[0] ?? null;
  const due = value(DUE_PROPERTY);
  const assigned = value(ASSIGNEES_PROPERTY);
  return {
    data: {
      id: task.id,
      title,
      description,
      stageId,
      priority: priority ?? null,
      deadline: due?.type === 'Date' ? due.value : null,
      assigneeIds:
        assigned?.type === 'EntityReference'
          ? assigned.value.filter((ref) => ref.entity_type === 'USER').map((ref) => ref.entity_id)
          : [],
      url: task.webUrl(),
    },
  };
}
