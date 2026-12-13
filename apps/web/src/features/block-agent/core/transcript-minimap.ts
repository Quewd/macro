/**
 * The transcript minimap: one short dash per message down the chat's left
 * edge. Dashes are even at rest and swell around one place, the messages on
 * screen are the current position, and each dash names its message's first
 * line.
 */
import { stripAgentContext } from '@quewd/lexical-core/utils/parsers';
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
    stripAgentContext(text)
      .replace(/```[\s\S]*?```/g, ' ')
      .split('\n')
      .map((part) => part.replace(/[*_`#>]+/g, '').trim())
      .find(Boolean) ?? '';
  return line.length > LABEL_CHARS
    ? `${line.slice(0, LABEL_CHARS - 1)}…`
    : line;
}

/**
 * Dashes for `messages` in transcript order. `onScreen` holds the row ids
 * on screen (event rows included); without any, the newest message is the
 * current position.
 */
export function minimapMarks(
  messages: readonly FoldedMessage[],
  onScreen: ReadonlySet<string> | undefined
): MinimapMark[] {
  const ordered = messages
    .map((message, index) => ({ message, index }))
    .toSorted((a, b) => a.message.turn - b.message.turn || a.index - b.index)
    .map(({ message }) => message);
  const ids = ordered.map(
    (message) => `${message.agentSessionId}:${message.key}`
  );
  const known = ids.some((id) => onScreen?.has(id));
  return ordered.map((message, index) => ({
    id: ids[index] ?? '',
    kind: message.author.kind === 'user' ? 'user' : 'agent',
    label: firstLine(message),
    active: known
      ? onScreen?.has(ids[index] ?? '') === true
      : index === ordered.length - 1,
  }));
}

/** Pixel widths of a dash: away from the swell, then 0, 1, 2, and 3 from its centre. */
const REST_WIDTH = 8;
const SWELL_WIDTHS = [18, 15, 12, 10] as const;

/**
 * Each dash's width in pixels. All are even except a swell centred on the
 * `hovered` dash, or on the newest message on screen while none is hovered.
 */
export function dashWidths(
  marks: readonly MinimapMark[],
  hovered: number | undefined
): number[] {
  const centre = hovered ?? marks.findLastIndex((mark) => mark.active);
  return marks.map((_, index) =>
    centre < 0
      ? REST_WIDTH
      : (SWELL_WIDTHS[Math.abs(index - centre)] ?? REST_WIDTH)
  );
}
