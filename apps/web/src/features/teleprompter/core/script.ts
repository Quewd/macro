/**
 * A script split into the lines the prompter shows, and the places to jump to.
 * The text is shown as it was written, without the `#` that marks a chapter.
 */

/** A jump point, at the line it starts on. */
export interface Chapter {
  label: string;
  /** The index in `Script.lines` the chapter starts at. */
  line: number;
}

export interface Script {
  lines: string[];
  chapters: Chapter[];
}

const HEADING = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/;
/** A line that only names a chapter; nobody reads it out loud. */
export const isHeading = (line: string) => HEADING.test(line);
/** A line as the prompter shows it. */
export const shownLine = (line: string) => HEADING.exec(line)?.[1] ?? line;

const LABEL_WORDS = 6;

function labelOf(line: string): string {
  const words = line.trim().split(/\s+/);
  const label = words.slice(0, LABEL_WORDS).join(' ');
  return words.length > LABEL_WORDS ? `${label}…` : label;
}

/**
 * The script as the blocks it is written and jumped in: one per `#` heading,
 * or without any, one per paragraph.
 */
export function splitBlocks(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const headed = lines.some(isHeading);
  const blocks: string[][] = [];
  lines.forEach((line, index) => {
    const starts = headed
      ? isHeading(line)
      : line.trim() !== '' && !lines[index - 1]?.trim();
    if (starts || blocks.length === 0) blocks.push([]);
    blocks.at(-1)?.push(line);
  });
  return blocks
    .map((block) => block.join('\n').replace(/^\n+|\n+$/g, ''))
    .filter((block) => block.trim() !== '');
}

export const joinBlocks = (blocks: string[]) =>
  blocks.filter((block) => block.trim() !== '').join('\n\n');

/** Whether two scripts differ only in the blank lines around their blocks. */
export const sameScript = (a: string, b: string) =>
  joinBlocks(splitBlocks(a)) === joinBlocks(splitBlocks(b));

/** The script's lines and the line each block starts at. */
export function parseScript(text: string): Script {
  const lines = text.replace(/\r\n?/g, '\n').trimEnd().split('\n');
  const headed = lines.some(isHeading);
  const chapters = lines.flatMap((line, index) => {
    const heading = HEADING.exec(line);
    if (headed) return heading ? [{ label: heading[1], line: index }] : [];
    const starts = line.trim() !== '' && !lines[index - 1]?.trim();
    return starts ? [{ label: labelOf(line), line: index }] : [];
  });
  // Words before the first heading are a chapter too.
  const first = lines.findIndex((line) => line.trim() !== '');
  if (headed && first >= 0 && first < (chapters[0]?.line ?? 0))
    chapters.unshift({ label: labelOf(lines[first]), line: first });
  return { lines, chapters };
}

export const hasScript = (text: string) => text.trim() !== '';

export const countWords = (text: string) =>
  text.split(/\s+/).filter(Boolean).length;

/** The first words of a script, to name it by; undefined when it is blank. */
export function scriptTitle(text: string): string | undefined {
  const line = text.split('\n').find((candidate) => candidate.trim() !== '');
  return line === undefined ? undefined : labelOf(shownLine(line));
}
