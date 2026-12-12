// list_conversations: your chat inbox, with each conversation's last message.
type Input = { query?: string };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const query = input.query?.trim();
  const channels = query
    ? macro.channels.search(query, { maxItems: 50 })
    : macro.channels.list({ maxItems: 50 });
  const conversations = [];
  for await (const channel of channels) {
    let lastMessage = null;
    for await (const message of channel.messages({ maxItems: 1 })) {
      lastMessage = { id: message.id, text: await message.content(), createdAt: await message.createdAt() };
    }
    conversations.push({ id: channel.id, name: await channel.name(), lastMessage, url: channel.webUrl() });
  }
  return { data: { conversations } };
}
