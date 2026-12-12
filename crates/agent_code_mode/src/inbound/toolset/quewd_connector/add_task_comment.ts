// add_task_comment: comment on a task. An INTERNAL comment is posted only
// when no one outside the caller's team can open the task (requireTeamOnly).
type Input = { taskId: string; body: string; visibility: 'INTERNAL' | 'CLIENT' };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const task = macro.tasks.byId(input.taskId);
  if (input.visibility === 'INTERNAL') await requireTeamOnly(macro, task);
  const comment = await task.comment(input.body);
  return { data: { id: comment.id, taskId: task.id, visibility: input.visibility } };
}
