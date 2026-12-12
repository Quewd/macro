// send_chat_message: send a message to a conversation as you.
type Input = { channelId: string; body: string };

export async function main({ macro }: CodeContext) {
  const input = {} as Input;
  const message = await macro.channels.byId(input.channelId).send(input.body);
  return { data: { id: message.id, channelId: input.channelId, url: message.webUrl() } };
}
