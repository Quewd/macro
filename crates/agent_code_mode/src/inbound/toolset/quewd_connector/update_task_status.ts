// update_task_status: move a task to a stage (see list_stages).
type Input = { taskId: string; stageId: string; note?: string };

const STAGES = ['not_started', 'in_progress', 'in_review', 'completed', 'canceled'] as const;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const stage = STAGES.find((s) => s === input.stageId);
  if (!stage) throw new Error(`Unknown stageId ${input.stageId}; list_stages names the stages.`);
  const task = macro.tasks.byId(input.taskId);
  await task.setStatus(stage);
  if (input.note) await task.comment(input.note);
  return { data: { id: task.id, stageId: stage, url: task.webUrl() } };
}
