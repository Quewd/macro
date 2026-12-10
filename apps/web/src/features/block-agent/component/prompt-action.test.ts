/**
 * The composer's prompt action: what the draft and its chips become on the
 * wire. This is the contract `create-composer-controller.test.ts` covered
 * before #6518 moved sending onto the session's `issue`.
 */

import type { FoldedMessage } from '@service-agent-fold/generated/types';
import { describe, expect, it } from 'vitest';
import { promptActionOf, retryActionOf, turnIsBusy } from './prompt-action';

const uploaded = {
  id: 'file-1',
  name: 'screenshot.png',
  kind: 'image' as const,
  mimeType: 'image/png',
  size: 2048,
};

describe('the prompt action', () => {
  it('carries the attached files alongside the text', () => {
    expect(promptActionOf('look', [uploaded])).toEqual({
      type: 'prompt',
      prompt: 'look',
      attachments: [
        {
          uri: expect.stringContaining('file-1'),
          name: 'screenshot.png',
          mimeType: 'image/png',
          size: 2048,
        },
      ],
    });
  });

  it('omits the field entirely when nothing is attached', () => {
    expect(promptActionOf('look', [])).toEqual({
      type: 'prompt',
      prompt: 'look',
    });
  });

  it('leaves out a file that is still uploading', () => {
    expect(promptActionOf('look', [{ ...uploaded, pending: true }])).toEqual({
      type: 'prompt',
      prompt: 'look',
    });
  });

  it('sends attachments with no text at all', () => {
    const action = promptActionOf('', [uploaded]);
    expect(action).toMatchObject({ type: 'prompt', prompt: '' });
    expect(
      'attachments' in action ? action.attachments : undefined
    ).toHaveLength(1);
  });
});

describe('retryActionOf', () => {
  const msg = (
    key: string,
    author: 'user' | 'agent',
    parts: FoldedMessage['parts']
  ): FoldedMessage => ({
    agentSessionId: 's',
    key,
    turn: 0,
    author:
      author === 'user' ? { kind: 'user', userId: null } : { kind: 'agent' },
    parts,
    requestId: null,
    stop: null,
    pending: false,
    segments: [],
    phase: null,
    postedAt: null,
  });

  it('re-sends the nearest prompt before the reply', () => {
    const messages = [
      msg('0:user', 'user', [{ kind: 'text', text: 'first' }]),
      msg('1:agent', 'agent', [{ kind: 'text', text: 'a' }]),
      msg('2:user', 'user', [{ kind: 'text', text: 'second' }]),
      msg('3:agent', 'agent', [{ kind: 'text', text: 'b' }]),
    ];
    expect(retryActionOf(messages, '3:agent')).toEqual(
      promptActionOf('second', [])
    );
    expect(retryActionOf(messages, '1:agent')).toEqual(
      promptActionOf('first', [])
    );
  });

  it('has nothing to re-send without a prior prompt', () => {
    expect(
      retryActionOf([msg('1:agent', 'agent', [])], '1:agent')
    ).toBeUndefined();
  });

  it('counts starting, running and blocked turns as busy', () => {
    expect(turnIsBusy('running')).toBe(true);
    expect(turnIsBusy('starting')).toBe(true);
    expect(turnIsBusy('blocked')).toBe(true);
    expect(turnIsBusy('idle')).toBe(false);
    expect(turnIsBusy('failed')).toBe(false);
  });
});
