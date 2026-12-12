// update_task: change a task's title, description, deadline or stage.
type Input = {
  taskId: string;
  title?: string;
  description?: string | null;
  deadline?: string | null;
  stageId?: string;
};

const DUE = '00000001-0000-0000-0000-000000000004';
const STAGES = ['not_started', 'in_progress', 'in_review', 'completed', 'canceled'] as const;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const stage = STAGES.find((s) => s === input.stageId);
  if (input.stageId !== undefined && !stage) {
    throw new Error(`Unknown stageId ${input.stageId}; list_stages names the stages.`);
  }
  const task = macro.tasks.byId(input.taskId);
  const changed: string[] = [];
  if (input.title !== undefined) {
    await task.rename(input.title);
    changed.push('title');
  }
  if (input.description !== undefined) {
    const { revision } = await task.contentWithRevision();
    await task.setContent(input.description ?? '', { expectedRevision: revision });
    changed.push('description');
  }
  if (input.deadline !== undefined) {
    if (input.deadline === null) {
      const due = (await task.properties()).find((p) => p.definition.id === DUE);
      if (due) await task.deleteProperty(due);
    } else {
      await task.setProperty(macro.properties.definition(DUE), {
        type: 'date',
        value: new Date(input.deadline).toISOString(),
        has_time: true,
      });
    }
    changed.push('deadline');
  }
  if (stage) {
    await task.setStatus(stage);
    changed.push('stageId');
  }
  return { data: { id: task.id, changed, url: task.webUrl() } };
}
