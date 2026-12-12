// list_conversations: your chat inbox, with each conversation's last message.
type Input = { query?: string };

const CONVERSATION_PAGE = 50;

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const query = input.query?.trim();
  const channels = await collect(
    query
      ? macro.channels.search(query, { maxItems: CONVERSATION_PAGE })
      : macro.channels.list({ maxItems: CONVERSATION_PAGE }),
  );
  const conversations = await mapLimit(channels, async (channel) => {
    const [name, [last]] = await Promise.all([channel.name(), collect(channel.messages({ maxItems: 1 }))]);
    const lastMessage = last
      ? { id: last.id, text: await last.content(), createdAt: await last.createdAt() }
      : null;
    return { id: channel.id, name, lastMessage, url: channel.webUrl() };
  });
  return { data: { conversations, ...truncation(channels.length, CONVERSATION_PAGE, 'conversations') } };
}
