// update_task_status: move a task to a stage (see list_stages). An INTERNAL
// note is refused, before anything moves, unless only the caller's team can
// open the task. Once the move lands, a failed note is reported, not thrown.
type Input = { taskId: string; stageId: Stage; note?: string; visibility?: 'INTERNAL' | 'CLIENT' };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const task = macro.tasks.byId(input.taskId);
  const note = input.note?.trim() ? input.note : undefined;
  if (note && input.visibility === 'INTERNAL') await requireTeamOnly(macro, task);
  await task.setStatus(input.stageId);
  let warning: string | undefined;
  if (note) {
    try {
      await task.comment(note);
    } catch (error) {
      warning = `Moved to ${input.stageId}, but the note was not posted: ${String(error)}. Post it with add_task_comment; do not move the task again.`;
    }
  }
  return { data: { id: task.id, stageId: input.stageId, url: task.webUrl(), ...(warning ? { warning } : {}) } };
}
