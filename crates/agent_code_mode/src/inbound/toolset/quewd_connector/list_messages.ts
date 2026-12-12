// list_messages: the messages in one conversation, newest first.
type Input = { channelId: string; cursor?: string; limit: number };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const found = await collect(macro.channels.byId(input.channelId).messages({ maxItems: input.limit }));
  const messages = await mapLimit(found, async (message) => {
    const [text, author, createdAt] = await Promise.all([message.content(), message.author(), message.createdAt()]);
    return { id: message.id, text, authorId: author.id, createdAt };
  });
  const page = truncation(found.length, input.limit, 'messages');
  return {
    data: {
      messages,
      nextCursor: null,
      truncated: page.truncated,
      ...(page.truncated ? { note: `${page.note} V2 cannot page past them; ask for a larger limit (up to 100).` } : {}),
    },
  };
}
