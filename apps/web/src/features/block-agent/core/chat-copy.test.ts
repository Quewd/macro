import type { FoldedMessage } from '@service-agent-fold/generated/types';
import { describe, expect, it } from 'vitest';
import { lastCodeBlock, lastReplyText } from './chat-copy';

const message = (kind: string, text: string) =>
  ({
    author: { kind },
    parts: [{ kind: 'text', text }],
  }) as unknown as FoldedMessage;

describe('chat copy', () => {
  it('takes the newest agent reply, not a later prompt', () => {
    expect(
      lastReplyText([
        message('agent', 'old'),
        message('agent', 'new'),
        message('user', 'thanks'),
      ])
    ).toBe('new');
    expect(lastReplyText([message('user', 'hi')])).toBeUndefined();
  });

  it('takes the body of the last fenced block', () => {
    expect(lastCodeBlock('a\n```js\none\n```\nb\n```\ntwo\nlines\n```')).toBe(
      'two\nlines'
    );
    expect(lastCodeBlock('no code')).toBeUndefined();
  });
});
