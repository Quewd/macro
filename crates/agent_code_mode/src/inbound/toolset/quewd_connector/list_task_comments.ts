// list_task_comments: the comments on one task, oldest thread first.
type Input = { taskId: string; filter: 'all' | 'open' | 'resolved' };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const threads = (await macro.tasks.byId(input.taskId).comments())
    .reverse()
    .filter(({ thread }) => input.filter === 'all' || (input.filter === 'resolved') === Boolean(thread.resolved));
  const flat = threads.flatMap(({ thread, comments }) => comments.map((comment) => ({ thread, comment })));
  const comments = await mapLimit(flat, async ({ thread, comment }) => {
    const [author, text, createdAt] = await Promise.all([comment.author(), comment.text(), comment.createdAt()]);
    return { id: comment.id, threadId: thread.root_id, text, authorId: author.id, createdAt, resolved: Boolean(thread.resolved) };
  });
  return { data: { comments } };
}
