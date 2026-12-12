// list_task_revision_notes: approve / send-back decisions on one task.
type Input = { taskId: string };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const task = macro.tasks.byId(input.taskId);
  // Reading the name proves the task exists and is yours to read.
  const title = await task.name();
  return {
    data: {
      taskId: task.id,
      title,
      notes: [],
      note: 'Quewd V2 keeps no separate approve or send-back record: review notes are comments, so read them with list_task_comments.',
    },
  };
}
