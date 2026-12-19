import type { CombinedRecipientItem } from '@core/user';
import type { RecipientSourceInput } from '@core/user/recipient-source';
import { createRoot } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import {
  createMessageRecipients,
  type MessageRecipient,
  reuseCreatedChannel,
  asSendFailure,
  SEND_FAILED_MESSAGE,
  sendToNewConversation,
} from './message-recipients';

const person = {
  kind: 'user',
  id: 'macro|person@example.com',
  data: { id: 'macro|person@example.com' },
} as unknown as CombinedRecipientItem<'user'>;
const channel = {
  kind: 'channel',
  id: 'channel-1',
  data: { id: 'channel-1', name: 'design' },
} as unknown as CombinedRecipientItem<'channel'>;

vi.mock('@queries/contacts/recipient-source', () => ({
  useCombinedRecipientSource: () => ({
    items: () => [person, channel],
    loading: () => false,
    error: () => null,
    incomplete: () => false,
    hasNext: () => false,
    windowKey: () => undefined,
    next: async () => {},
    retry: async () => {},
  }),
}));

function withRecipients(
  test: (r: ReturnType<typeof createMessageRecipients>) => void
) {
  createRoot((dispose) => {
    test(createMessageRecipients());
    dispose();
  });
}

const sourceInput: RecipientSourceInput = {
  search: () => '',
  enabled: () => true,
  selfId: () => undefined,
  senderDomain: () => undefined,
  includeSelf: () => false,
};

describe('message recipients', () => {
  it('offers channels only while nothing is picked', () => {
    withRecipients((recipients) => {
      const source = recipients.createSource(sourceInput);
      expect(source.items().map((item) => item.kind)).toEqual([
        'user',
        'channel',
      ]);

      recipients.select([person as MessageRecipient]);

      expect(source.items().map((item) => item.kind)).toEqual(['user']);
      expect(recipients.isFull()).toBe(false);

      recipients.select([]);
      expect(source.items().map((item) => item.kind)).toEqual([
        'user',
        'channel',
      ]);
    });
  });

  it('fills the field with a picked channel until it is removed', () => {
    withRecipients((recipients) => {
      recipients.select([channel as MessageRecipient]);
      expect(recipients.selectedChannel()?.id).toBe('channel-1');
      expect(recipients.isFull()).toBe(true);

      recipients.select([]);
      expect(recipients.isFull()).toBe(false);
    });
  });
});

describe('sendToNewConversation', () => {
  const post = {
    content: 'hello',
    mentions: [],
    attachments: [],
    navigate: { navigate: true, mergeHistory: true },
  };
  const sentResult = {
    channelId: 'dm-1',
    messageResponse: { id: 'm-1' },
    navigateToChannel: async () => {},
  };
  type Deps = Parameters<typeof sendToNewConversation>[0];
  const deps = (over: Record<string, unknown> = {}) =>
    ({
      sendToUsers: vi.fn(async () => sentResult),
      sendToChannel: vi.fn(async () => sentResult),
      createPrivateChannel: vi.fn(async () => ({ id: 'group-1' })),
      ...over,
    }) as unknown as Deps;

  it('throws when the first DM message does not go out, so the draft comes back', async () => {
    const d = deps({ sendToUsers: vi.fn(async () => undefined) });
    await expect(
      sendToNewConversation(d, {
        ...post,
        users: ['macro|b@example.com'],
        channelName: '',
      })
    ).rejects.toThrow(SEND_FAILED_MESSAGE);
  });

  it('throws when the first message of a named group does not go out', async () => {
    const d = deps({ sendToChannel: vi.fn(async () => undefined) });
    await expect(
      sendToNewConversation(d, {
        ...post,
        users: ['macro|b@example.com', 'macro|c@example.com'],
        channelName: 'Design',
      })
    ).rejects.toThrow(SEND_FAILED_MESSAGE);
    expect(d.createPrivateChannel).toHaveBeenCalledWith({
      name: 'Design',
      participants: ['macro|b@example.com', 'macro|c@example.com'],
    });
  });

  it('sends a DM to one person and resolves with the sent message', async () => {
    const d = deps();
    await expect(
      sendToNewConversation(d, {
        ...post,
        users: ['macro|b@example.com'],
        channelName: '',
      })
    ).resolves.toBe(sentResult);
    expect(d.sendToUsers).toHaveBeenCalledWith({
      ...post,
      users: ['macro|b@example.com'],
    });
    expect(d.createPrivateChannel).not.toHaveBeenCalled();
  });

  it('sends to an unnamed group as people, not a new channel', async () => {
    const d = deps();
    await sendToNewConversation(d, {
      ...post,
      users: ['macro|b@example.com', 'macro|c@example.com'],
      channelName: '',
    });
    expect(d.sendToUsers).toHaveBeenCalled();
    expect(d.createPrivateChannel).not.toHaveBeenCalled();
  });
});

describe('reuseCreatedChannel', () => {
  it('reuses the channel a failed first try made, for the same name and people', async () => {
    let n = 0;
    const create = vi.fn(async () => ({ id: `group-${++n}` }));
    const createOnce = reuseCreatedChannel(create);
    const first = await createOnce({
      name: 'Design',
      participants: ['b', 'c'],
    });
    const retry = await createOnce({
      name: 'Design',
      participants: ['c', 'b'],
    });
    expect(retry.id).toBe(first.id);
    expect(create).toHaveBeenCalledTimes(1);
    const other = await createOnce({ name: 'Ops', participants: ['b', 'c'] });
    expect(other.id).not.toBe(first.id);
  });

  it('tries again when the create itself failed', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ id: 'group-1' });
    const createOnce = reuseCreatedChannel(create);
    await expect(
      createOnce({ name: 'Design', participants: ['b'] })
    ).rejects.toThrow('down');
    await expect(
      createOnce({ name: 'Design', participants: ['b'] })
    ).resolves.toEqual({ id: 'group-1' });
  });
});

describe('asSendFailure', () => {
  it('shows the composer failure text instead of a raw server error', async () => {
    await expect(
      asSendFailure(async () => {
        throw new Error('HTTP 502: upstream connect error');
      })
    ).rejects.toThrow(SEND_FAILED_MESSAGE);
  });

  it('passes the result through when the send goes out', async () => {
    await expect(asSendFailure(async () => 'ok')).resolves.toBe('ok');
  });
});
