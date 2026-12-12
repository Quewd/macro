// list_messages: the messages in one conversation, newest first.
type Input = { channelId: string; cursor?: string; limit: number };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const messages = [];
  for await (const message of macro.channels.byId(input.channelId).messages({ maxItems: input.limit })) {
    const author = await message.author();
    messages.push({
      id: message.id,
      text: await message.content(),
      authorId: author.id,
      createdAt: await message.createdAt(),
    });
  }
  return { data: { messages, nextCursor: null } };
}
