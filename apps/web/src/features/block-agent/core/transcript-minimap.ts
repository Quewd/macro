/**
 * The transcript minimap: one short dash per turn down the chat's left
 * edge. Dashes are even at rest and swell around one place, the messages on
 * screen are the current position, and each dash names its prompt's first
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

/** A turn's dash before it knows whether it is on screen. */
export type MinimapTurn = {
  id: string;
  kind: 'user' | 'agent';
  label: string;
  /** Every row id of the turn: the prompt and what answered it. */
  rowIds: readonly string[];
};

/**
 * The turns of `messages`, in transcript order: a prompt and everything the
 * agent answers it. Costs a pass over every message's text, so callers keep
 * it apart from scrolling.
 */
export function minimapTurns(
  messages: readonly FoldedMessage[]
): MinimapTurn[] {
  const ordered = messages
    .map((message, index) => ({ message, index }))
    .toSorted((a, b) => a.message.turn - b.message.turn || a.index - b.index)
    .map(({ message }) => message);
  const turns: { message: FoldedMessage; ids: string[] }[] = [];
  for (const message of ordered) {
    const id = `${message.agentSessionId}:${message.key}`;
    const open = turns.at(-1);
    if (message.author.kind === 'user' || !open) {
      turns.push({ message, ids: [id] });
    } else {
      open.ids.push(id);
    }
  }
  return turns.map((turn) => ({
    id: turn.ids[0] ?? '',
    kind: turn.message.author.kind === 'user' ? 'user' : 'agent',
    label: firstLine(turn.message),
    rowIds: turn.ids,
  }));
}

/**
 * Dashes for `turns`. A turn is current while any of its rows is on screen
 * (`onScreen` holds the row ids, event rows included); with none known, the
 * newest turn is the current position.
 */
export function markTurns(
  turns: readonly MinimapTurn[],
  onScreen: ReadonlySet<string> | undefined
): MinimapMark[] {
  const known = turns.some((turn) =>
    turn.rowIds.some((id) => onScreen?.has(id))
  );
  return turns.map((turn, index) => ({
    id: turn.id,
    kind: turn.kind,
    label: turn.label,
    active: known
      ? turn.rowIds.some((id) => onScreen?.has(id))
      : index === turns.length - 1,
  }));
}

export function minimapMarks(
  messages: readonly FoldedMessage[],
  onScreen: ReadonlySet<string> | undefined
): MinimapMark[] {
  return markTurns(minimapTurns(messages), onScreen);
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
