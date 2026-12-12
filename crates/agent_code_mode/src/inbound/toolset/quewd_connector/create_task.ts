// create_task: create a task in a project.
type Input = {
  projectId: string;
  title: string;
  description?: string;
  stageId?: string;
  deadline?: string;
};

const STAGES = ['not_started', 'in_progress', 'in_review', 'completed', 'canceled'] as const;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const stage = STAGES.find((s) => s === input.stageId);
  if (input.stageId && !stage) {
    throw new Error(`Unknown stageId ${input.stageId}; list_stages names the stages.`);
  }
  const task = await macro.tasks.create({
    name: input.title,
    ...(input.description ? { markdown: input.description } : {}),
    project: macro.projects.byId(input.projectId),
    ...(input.deadline ? { dueDate: new Date(input.deadline), withTimes: true } : {}),
  });
  if (stage && stage !== 'not_started') await task.setStatus(stage);
  return { data: { id: task.id, title: input.title, stageId: stage ?? 'not_started', url: task.webUrl() } };
}
