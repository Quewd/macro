// add_task_comment: comment on a task.
type Input = { taskId: string; body: string; visibility: 'INTERNAL' | 'CLIENT' };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const comment = await macro.tasks.byId(input.taskId).comment(input.body);
  return {
    data: {
      id: comment.id,
      taskId: input.taskId,
      note: `Quewd V2 has no ${input.visibility === 'CLIENT' ? 'client-only' : 'internal-only'} comments: this one is seen by everyone the task is shared with.`,
    },
  };
}
