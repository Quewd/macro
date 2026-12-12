// list_tasks: tasks you can see, filtered by stage or a search term.
type Input = {
  projectId?: string;
  brandId?: string;
  stageId?: Stage;
  search?: string;
  includeArchived?: boolean;
};

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const all = await macro.tasks.list({ maxItems: TASK_PAGE });
  const term = input.search?.trim().toLowerCase();
  const tasks = all
    .filter((row) => input.includeArchived || !isDone(row.status))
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
  const page = truncation(all.length, TASK_PAGE, 'tasks');
  const ignored = [input.projectId && 'projectId', input.brandId && 'brandId'].filter(Boolean);
  const notes = [
    page.truncated ? page.note : null,
    ignored.length ? `Quewd V2 does not filter tasks by ${ignored.join(' or ')}; filter by search instead.` : null,
  ].filter(Boolean);
  return { data: { tasks, truncated: page.truncated, ...(notes.length ? { note: notes.join(' ') } : {}) } };
}
