// list_task_comments: the comments on one task, oldest thread first.
type Input = { taskId: string; filter: 'all' | 'open' | 'resolved' };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const threads = await macro.tasks.byId(input.taskId).comments();
  const comments = [];
  for (const { thread, comments: thread_comments } of threads.reverse()) {
    const resolved = Boolean(thread.resolved);
    if (input.filter === 'open' && resolved) continue;
    if (input.filter === 'resolved' && !resolved) continue;
    for (const comment of thread_comments) {
      const author = await comment.author();
      comments.push({
        id: comment.id,
        threadId: thread.root_id,
        text: await comment.text(),
        authorId: author.id,
        createdAt: await comment.createdAt(),
        resolved,
      });
    }
  }
  return { data: { comments } };
}
