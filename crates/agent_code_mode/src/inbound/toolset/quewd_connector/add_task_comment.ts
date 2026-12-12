// add_task_comment: comment on a task. An INTERNAL comment is posted only
// when no one outside the caller's team can open the task, because V2 shows
// a task's comments to everyone who can open it.
type Input = { taskId: string; body: string; visibility: 'INTERNAL' | 'CLIENT' };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const task = macro.tasks.byId(input.taskId);
  if (input.visibility === 'INTERNAL') {
    const [sharing, grants, teammates, me] = await Promise.all([
      task.sharePermissions(),
      task.access.direct(),
      macro.users.teammates(),
      macro.users.me(),
    ]);
    const team = new Set([me.id, ...teammates.map((user) => user.id)]);
    const outside = [
      sharing.linkShare === 'PUBLIC' ? 'it is shared by public link' : null,
      sharing.channelSharePermissions?.length ? 'it is shared to a channel' : null,
      [sharing.owner, ...grants.map((grant) => grant.user.id)].some((id) => !team.has(id))
        ? 'someone outside your team can open it'
        : null,
    ].filter((reason): reason is string => reason !== null);
    if (outside.length) {
      throw new Error(
        `Not posted: an INTERNAL comment stays inside your team, but ${outside.join(' and ')}. Nothing was posted. Use visibility CLIENT only if everyone who can open the task may read it.`,
      );
    }
  }
  const comment = await task.comment(input.body);
  return { data: { id: comment.id, taskId: task.id, visibility: input.visibility } };
}
