/**
 * The transcript minimap: one short dash per message down the chat's left
 * edge. A prompt's dash is longer than a reply's, the messages on screen are
 * the current position, and each dash names its message's first line.
 */
import type { FoldedMessage } from '@service-agent-fold/generated/types';

export type MinimapMark = {
  /** The transcript row id (`<session>:<key>`), for scrolling to it. */
  id: string;
  kind: 'user' | 'agent';
  /** The message's first line, plain text; empty while nothing is written. */
  label: string;
  /** On screen now. */
  active: boolean;
};

const LABEL_CHARS = 80;

/** The first non-empty line of a message's text, without markdown marks. */
function firstLine(message: FoldedMessage): string {
  const text = message.parts
    .map((part) =>
      'text' in part && typeof part.text === 'string' ? part.text : ''
    )
    .join('\n');
  const line =
    text
      .replace(/```[\s\S]*?```/g, ' ')
      .split('\n')
      .map((part) => part.replace(/[*_`#>]+/g, '').trim())
      .find(Boolean) ?? '';
  return line.length > LABEL_CHARS
    ? `${line.slice(0, LABEL_CHARS - 1)}…`
    : line;
}

/**
 * Dashes for `messages` in transcript order. `visible` is the first and last
 * row on screen; without it the newest message is the current position.
 */
export function minimapMarks(
  messages: readonly FoldedMessage[],
  visible: { first: string; last: string } | undefined
): MinimapMark[] {
  const ordered = messages
    .map((message, index) => ({ message, index }))
    .toSorted((a, b) => a.message.turn - b.message.turn || a.index - b.index)
    .map(({ message }) => message);
  const ids = ordered.map(
    (message) => `${message.agentSessionId}:${message.key}`
  );
  const first = visible ? ids.indexOf(visible.first) : -1;
  const last = visible ? ids.indexOf(visible.last) : -1;
  const known = first !== -1 && last !== -1;
  return ordered.map((message, index) => ({
    id: ids[index] ?? '',
    kind: message.author.kind === 'user' ? 'user' : 'agent',
    label: firstLine(message),
    active: known
      ? index >= first && index <= last
      : index === ordered.length - 1,
  }));
}
