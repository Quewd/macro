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
 * Chapters are the lines that start with `#`. A script without any has one
 * chapter per paragraph, as long as it has more than one paragraph.
 */
export function parseScript(text: string): Script {
  const lines = text.replace(/\r\n?/g, '\n').trimEnd().split('\n');
  const headings = lines.flatMap((line, index) => {
    const heading = HEADING.exec(line);
    return heading ? [{ label: heading[1], line: index }] : [];
  });
  if (headings.length > 0) return { lines, chapters: headings };
  const paragraphs = lines.flatMap((line, index) => {
    const starts = line.trim() !== '' && !lines[index - 1]?.trim();
    return starts ? [{ label: labelOf(line), line: index }] : [];
  });
  return { lines, chapters: paragraphs.length > 1 ? paragraphs : [] };
}

export const hasScript = (text: string) => text.trim() !== '';

export const countWords = (text: string) =>
  text.split(/\s+/).filter(Boolean).length;

/** The first words of a script, to name it by; undefined when it is blank. */
export function scriptTitle(text: string): string | undefined {
  const line = text.split('\n').find((candidate) => candidate.trim() !== '');
  return line === undefined ? undefined : labelOf(shownLine(line));
}
