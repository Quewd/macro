import { selectConversationRecipients } from '@app/features/agent-dms/core/personas';
import type { ReferredFrom } from '@components/app/split-layout/layoutManager';
import type { CombinedRecipientItem, WithCustomUserInput } from '@core/user';
import type { RecipientSourceInput } from '@core/user/recipient-source';
import type { useSendMessageToPeople } from '@core/util/channels';
import { Telemetry } from '@macro-inc/observability';
import { useCombinedRecipientSource } from '@queries/contacts/recipient-source';
import { createMemo, createSignal } from 'solid-js';

/** Who a new message can go to: people, agents, or one existing channel. */
export type MessageRecipient = WithCustomUserInput<
  'user' | 'contact' | 'agent' | 'channel'
>;

/**
 * The To field of a new message, shared by the new-message composer and the
 * native share sheet. A message goes to people or to one existing channel,
 * never both: channels are offered only while nothing is picked, and a picked
 * channel fills the field (pass `isFull` to `RecipientSelector.full`) until it
 * is removed.
 */
export function createMessageRecipients() {
  const [selected, setSelected] = createSignal<MessageRecipient[]>([]);

  const select = (next: MessageRecipient[]) => {
    setSelected(selectConversationRecipients(next));
  };

  const selectedChannel = () => {
    const recipient = selected()[0];
    return recipient?.kind === 'channel' ? recipient : undefined;
  };

  const createSource = (input: RecipientSourceInput) => {
    const source = useCombinedRecipientSource(input);
    const items = createMemo((): CombinedRecipientItem<'user' | 'channel'>[] =>
      selected().length === 0
        ? source.items()
        : source.items().filter((item) => item.kind !== 'channel')
    );
    return { ...source, items };
  };

  return {
    selected,
    select,
    selectedChannel,
    isFull: () => selectedChannel() !== undefined,
    createSource,
  };
}

/** What a new-message send says when the message did not go out. */
export const SEND_FAILED_MESSAGE =
  'Could not send your message. Your draft has been kept.';

type SendToChannel = ReturnType<typeof useSendMessageToPeople>['sendToChannel'];
type ChannelPost = Pick<
  Parameters<SendToChannel>[0],
  'channelId' | 'content' | 'mentions' | 'attachments'
>;

/**
 * Posts a new message into an existing channel without leaving the current
 * view. Throws when the post fails, so the caller keeps the draft; the result
 * can open the channel at the message.
 */
export function postToExistingChannel(
  sendToChannel: SendToChannel,
  args: ChannelPost & {
    /** The span name, one per surface. */
    span: string;
    /** What the returned `navigateToChannel` opens the channel as. */
    referredFrom?: ReferredFrom;
  }
) {
  return Telemetry.span(args.span, async (span) => {
    span.setAttr('channel.id', args.channelId);
    const sent = await sendToChannel({
      channelId: args.channelId,
      content: args.content,
      mentions: args.mentions,
      attachments: args.attachments,
      navigate: {
        navigate: false,
        mergeHistory: true,
        referredFrom: args.referredFrom,
      },
      parentSpan: Telemetry.captureContext(),
    });
    span.setAttr(`${args.span}.outcome`, sent ? 'sent' : 'failed');
    if (!sent) throw new Error(SEND_FAILED_MESSAGE);
    return sent;
  });
}

type SendToUsers = ReturnType<typeof useSendMessageToPeople>['sendToUsers'];
type NewConversationNavigation = Parameters<SendToUsers>[0]['navigate'];

/**
 * Sends the first message to people: one person's DM, or, when two or more
 * are picked and the group is named, a new private channel. Both sends report
 * a failure by resolving empty rather than throwing, so this throws for them:
 * the composer clears its draft before the send and only puts it back, with
 * the error, when the send throws.
 */
export async function sendToNewConversation(
  deps: {
    sendToUsers: SendToUsers;
    sendToChannel: SendToChannel;
    createPrivateChannel: (args: {
      name: string;
      participants: string[];
    }) => Promise<{ id: string }>;
  },
  args: Pick<ChannelPost, 'content' | 'mentions' | 'attachments'> & {
    users: string[];
    channelName: string;
    navigate: NewConversationNavigation;
  }
) {
  const post = {
    content: args.content,
    mentions: args.mentions,
    attachments: args.attachments,
    navigate: args.navigate,
  };
  const sent =
    args.channelName && args.users.length > 1
      ? await deps.sendToChannel({
          ...post,
          channelId: (
            await deps.createPrivateChannel({
              name: args.channelName,
              participants: args.users,
            })
          ).id,
        })
      : await deps.sendToUsers({ ...post, users: args.users });
  if (!sent) throw new Error(SEND_FAILED_MESSAGE);
  return sent;
}

/**
 * Wraps a group-channel create so a retry after a failed first message posts
 * into the channel the first try made, instead of making another empty one
 * with the same name and people.
 */
export function reuseCreatedChannel(
  create: (args: {
    name: string;
    participants: string[];
  }) => Promise<{ id: string }>
) {
  const made = new Map<string, string>();
  return async (args: { name: string; participants: string[] }) => {
    const key = JSON.stringify([args.name, [...args.participants].sort()]);
    const existing = made.get(key);
    if (existing) return { id: existing };
    const { id } = await create(args);
    made.set(key, id);
    return { id };
  };
}

/**
 * Runs a new-message send and turns any failure into the composer's one
 * failure text, so a raw server or network error never shows above the box.
 * The original error is logged and kept as the cause.
 */
export async function asSendFailure<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof Error && error.message === SEND_FAILED_MESSAGE))
      console.error('new message send failed', error);
    throw new Error(SEND_FAILED_MESSAGE, { cause: error });
  }
}
