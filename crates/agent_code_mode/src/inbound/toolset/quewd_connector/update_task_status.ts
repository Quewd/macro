// update_task_status: move a task to a stage (see list_stages). The note is
// a comment; if the move lands and the note fails, that is reported, not thrown.
type Input = { taskId: string; stageId: Stage; note?: string };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const task = macro.tasks.byId(input.taskId);
  await task.setStatus(input.stageId);
  let warning: string | undefined;
  if (input.note?.trim()) {
    try {
      await task.comment(input.note);
    } catch (error) {
      warning = `Moved to ${input.stageId}, but the note was not posted: ${String(error)}. Post it with add_task_comment; do not move the task again.`;
    }
  }
  return { data: { id: task.id, stageId: input.stageId, url: task.webUrl(), ...(warning ? { warning } : {}) } };
}
