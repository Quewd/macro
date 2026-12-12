// add_task_comment: comment on a task. INTERNAL is always refused
// (refuseInternal): V2 has no internal-only comments.
type Input = { taskId: string; body: string; visibility: 'INTERNAL' | 'CLIENT' };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  if (input.visibility !== 'CLIENT') refuseInternal(); // INTERNAL is the default
  const task = macro.tasks.byId(input.taskId);
  const comment = await task.comment(input.body);
  return { data: { id: comment.id, taskId: task.id, visibility: input.visibility } };
}
