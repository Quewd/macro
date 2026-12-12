// list_tasks: tasks you can see, filtered by stage or a search term.
type Input = {
  projectId?: string;
  brandId?: string;
  stageId?: string;
  search?: string;
  includeArchived?: boolean;
};

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const rows = await macro.tasks.list({ open: !input.includeArchived, maxItems: 200 });
  const term = input.search?.trim().toLowerCase();
  const tasks = rows
    .filter((row) => !input.stageId || row.status === input.stageId)
    .filter((row) => !term || row.name.toLowerCase().includes(term))
    .map((row) => ({
      id: row.task.id,
      title: row.name,
      stageId: row.status ?? null,
      priority: row.priority ?? null,
      deadline: row.dueDate ?? null,
      assigneeIds: row.assignees.map((user) => user.id),
      url: row.task.webUrl(),
    }));
  const ignored = [input.projectId && 'projectId', input.brandId && 'brandId'].filter(Boolean);
  return {
    data: {
      tasks,
      ...(ignored.length ? { note: `Quewd V2 does not filter tasks by ${ignored.join(' or ')}; filter by search instead.` } : {}),
    },
  };
}
