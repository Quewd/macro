// create_task: create a task in a project. Once it exists, a later failure
// is reported with its id instead of failing, so a retry never duplicates it.
type Input = {
  projectId: string;
  title: string;
  description?: string;
  stageId?: Stage;
  deadline?: string;
};

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const task = await macro.tasks.create({
    name: input.title.trim(),
    ...(input.description ? { markdown: input.description } : {}),
    project: macro.projects.byId(input.projectId),
    ...(input.deadline ? { dueDate: new Date(input.deadline), withTimes: true } : {}),
  });
  const stage = input.stageId ?? 'not_started';
  let warning: string | undefined;
  if (stage !== 'not_started') {
    try {
      await task.setStatus(stage);
    } catch (error) {
      warning = `The task was created but not moved to ${stage}: ${String(error)}. Do not create it again; move it with update_task_status.`;
    }
  }
  return {
    data: {
      id: task.id,
      title: input.title.trim(),
      stageId: warning ? 'not_started' : stage,
      url: task.webUrl(),
      ...(warning ? { warning } : {}),
    },
  };
}
