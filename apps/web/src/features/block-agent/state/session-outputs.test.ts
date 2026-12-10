import type { FoldedMessage } from '@service-agent-fold/generated/types';
import { describe, expect, it } from 'vitest';
import { summarize } from './session-outputs';

const message = (kind: string, parts: unknown[]) =>
  ({ author: { kind }, parts }) as unknown as FoldedMessage;

describe('summarize', () => {
  it('splits agent links into outputs and sources, ignoring pasted ones', () => {
    const result = summarize([
      message('user', [{ kind: 'text', text: 'see https://pasted.example' }]),
      message('agent', [
        {
          kind: 'text',
          text: 'Built http://localhost:3009/app. From https://github.com/a/b',
        },
        {
          kind: 'tool_use',
          status: 'completed',
          detail: { kind: 'subagent', title: 'Check' },
        },
        {
          kind: 'tool_use',
          status: 'running',
          detail: { kind: 'terminal', command: 'bun dev' },
        },
      ]),
    ]);
    expect(result).toEqual({
      outputs: ['http://localhost:3009/app'],
      sources: ['https://github.com/a/b'],
      subagents: [{ title: 'Check', status: 'completed' }],
      background: ['bun dev'],
    });
  });
});
