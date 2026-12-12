// update_task: change a task's title, description, deadline or stage. Each
// change is tried; once one has landed, later failures are reported beside it
// so a retry repeats only what failed.
type Input = {
  taskId: string;
  title?: string;
  description?: string | null;
  deadline?: string | null;
  stageId?: Stage;
};

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const task = macro.tasks.byId(input.taskId);
  const steps: [string, () => Promise<void>][] = [];
  if (input.title !== undefined) steps.push(['title', () => task.rename(input.title!.trim())]);
  if (input.description !== undefined) {
    steps.push([
      'description',
      async () => {
        const { revision } = await task.contentWithRevision();
        await task.setContent(input.description ?? '', { expectedRevision: revision });
      },
    ]);
  }
  if (input.deadline !== undefined) {
    steps.push([
      'deadline',
      async () => {
        if (input.deadline === null) {
          const due = (await task.properties()).find((p) => p.definition.id === DUE_PROPERTY);
          if (due) await task.deleteProperty(due);
        } else {
          await task.setProperty(macro.properties.definition(DUE_PROPERTY), {
            type: 'date',
            value: new Date(input.deadline!).toISOString(),
            has_time: true,
          });
        }
      },
    ]);
  }
  if (input.stageId) steps.push(['stageId', () => task.setStatus(input.stageId!)]);
  const changed: string[] = [];
  const failed: { field: string; error: string }[] = [];
  for (const [field, step] of steps) {
    try {
      await step();
      changed.push(field);
    } catch (error) {
      if (changed.length === 0 && failed.length === 0 && steps.length === 1) throw error;
      failed.push({ field, error: String(error) });
    }
  }
  if (changed.length === 0) throw new Error(`Nothing changed: ${failed.map((f) => `${f.field}: ${f.error}`).join('; ')}`);
  return {
    data: {
      id: task.id,
      changed,
      url: task.webUrl(),
      ...(failed.length ? { failed, warning: `Changed ${changed.join(', ')}; retry only ${failed.map((f) => f.field).join(', ')}.` } : {}),
    },
  };
}
