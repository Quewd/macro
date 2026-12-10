import type { FoldedMessage } from '@service-agent-fold/generated/types';
import { describe, expect, it } from 'vitest';
import { minimapMarks } from './transcript-minimap';

function message(
  turn: number,
  kind: 'user' | 'agent',
  text: string
): FoldedMessage {
  return {
    agentSessionId: 's',
    key: `${turn}:${kind}`,
    turn,
    author: kind === 'user' ? { kind, userId: 'me' } : { kind },
    requestId: null,
    parts: [{ kind: 'text', text }],
    stop: null,
    pending: false,
    segments: [],
    phase: null,
    postedAt: null,
  } as FoldedMessage;
}

const chat = [
  message(0, 'user', 'Fix the flaky login test\nIt fails on CI'),
  message(0, 'agent', '**Done.** The retry was missing.'),
  message(1, 'user', 'Now ship it'),
  message(1, 'agent', ''),
];

describe('the transcript minimap', () => {
  it('has one dash per message, in order, keyed like the transcript rows', () => {
    const marks = minimapMarks(chat, undefined);
    expect(marks.map((mark) => mark.id)).toEqual([
      's:0:user',
      's:0:agent',
      's:1:user',
      's:1:agent',
    ]);
    expect(marks.map((mark) => mark.kind)).toEqual([
      'user',
      'agent',
      'user',
      'agent',
    ]);
  });

  it('labels each dash with its first line, without markdown', () => {
    const marks = minimapMarks(chat, undefined);
    expect(marks[0]?.label).toBe('Fix the flaky login test');
    expect(marks[1]?.label).toBe('Done. The retry was missing.');
    expect(marks[3]?.label).toBe('');
  });

  it('marks the messages on screen as the current position', () => {
    const marks = minimapMarks(
      chat,
      new Set(['notification:n1', 's:0:agent', 's:1:user'])
    );
    expect(marks.map((mark) => mark.active)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('hides the agent context a prompt carries', () => {
    const wrapped = message(
      2,
      'user',
      '<m-agent-context>{"version":1,"text":"<instructions>be brief</instructions>"}</m-agent-context>\nWhat changed?'
    );
    expect(minimapMarks([wrapped], undefined)[0]?.label).toBe('What changed?');
  });

  it('with nothing known on screen, the newest message is current', () => {
    const marks = minimapMarks(chat, undefined);
    expect(marks.map((mark) => mark.active)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });
});
