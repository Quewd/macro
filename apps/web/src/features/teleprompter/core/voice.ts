import { isHeading } from './script';
import type { StageLayout } from './stage';

/** One word of the script and where it sits in its line. */
export interface SpokenWord {
  word: string;
  line: number;
  /** 0 for the line's first word, towards 1 for its last. */
  within: number;
}

export const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** The words of a script that are read out loud; chapter names are not. */
export function scriptWords(lines: string[]): SpokenWord[] {
  return lines.flatMap((text, line) => {
    if (isHeading(text)) return [];
    const words = wordsOf(text);
    return words.map((word, index) => ({
      word,
      line,
      within: index / words.length,
    }));
  });
}

/** How far ahead of the reader a heard word is looked for. */
const LOOK_AHEAD = 40;
/** A single word moves the script only this close to where the reader is. */
const NEAR = 3;

/**
 * The index of the word after the ones just heard, or `from` when they don't
 * match. Only looks forwards, so a repeated phrase can't throw the reader back.
 */
export function followWords(
  script: SpokenWord[],
  heard: string[],
  from: number
): number {
  const end = Math.min(script.length, from + LOOK_AHEAD);
  const [previous, last] = [heard.at(-2), heard.at(-1)];
  if (!last) return from;
  for (let index = from; index < end; index++) {
    if (script[index].word !== last) continue;
    const pair = previous && script[index - 1]?.word === previous;
    if (pair || (index - from < NEAR && last.length > 2)) return index + 1;
  }
  return from;
}

/** The first word of the row at `position`. */
export function wordAt(
  words: SpokenWord[],
  layout: StageLayout,
  position: number,
  row: number
): number {
  const index = words.findIndex(
    (word) => positionOfWord(word, layout, row) >= position
  );
  return index < 0 ? words.length : index;
}

/** The scroll position that puts the word's row on the reading line. */
export function positionOfWord(
  word: SpokenWord,
  layout: StageLayout,
  row: number
): number {
  const top = layout.tops[word.line] ?? 0;
  const rows = Math.max(
    1,
    Math.round((layout.heights[word.line] ?? row) / row)
  );
  const within =
    Math.floor(word.within * rows) *
    ((layout.heights[word.line] ?? row) / rows);
  return Math.min(layout.end, top + (rows > 1 ? within : 0));
}
