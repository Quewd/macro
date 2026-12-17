import { expect, it } from 'vitest';
import {
  countWords,
  hasScript,
  joinBlocks,
  parseScript,
  scriptTitle,
  shownLine,
  splitBlocks,
} from './script';

it('makes a chapter of every heading, keeping the text as written', () => {
  const text = '# Intro\nHello.\n\n## Offer ##\nBuy now.';
  const script = parseScript(text);
  expect(script.lines.join('\n')).toBe(text);
  expect(script.chapters).toEqual([
    { label: 'Intro', line: 0 },
    { label: 'Offer', line: 3 },
  ]);
});

it('makes a chapter of every paragraph when there are no headings', () => {
  const script = parseScript(
    'First paragraph here.\nSame one.\n\n  Second one is longer than six words.\n\n\nThird.'
  );
  expect(script.chapters).toEqual([
    { label: 'First paragraph here.', line: 0 },
    { label: 'Second one is longer than six…', line: 3 },
    { label: 'Third.', line: 6 },
  ]);
});

it('has one chapter for a single paragraph, and none when blank', () => {
  expect(parseScript('One paragraph only.').chapters).toHaveLength(1);
  expect(parseScript('#1 reason to buy').chapters).toEqual([
    { label: '#1 reason to buy', line: 0 },
  ]);
  expect(parseScript(' \n ').chapters).toEqual([]);
});

it('reads Windows line endings', () => {
  expect(parseScript('a\r\n\r\nb').lines).toEqual(['a', '', 'b']);
});

it('knows a blank script from a written one', () => {
  expect(hasScript(' \n ')).toBe(false);
  expect(hasScript('x')).toBe(true);
  expect(countWords('  one two\nthree ')).toBe(3);
  expect(countWords('')).toBe(0);
});

it('names a script by its first words', () => {
  expect(scriptTitle('\n# Launch video\nHello')).toBe('Launch video');
  expect(scriptTitle(' \n ')).toBeUndefined();
});

it('hides the mark of a chapter, and no other character', () => {
  expect(shownLine('## Offer ##')).toBe('Offer');
  expect(shownLine('#1 reason to buy')).toBe('#1 reason to buy');
  expect(shownLine('  Two  spaces ')).toBe('  Two  spaces ');
});

const CLIENT_SCRIPTS = [
  'One line.',
  'First.\n\nSecond,  with  two spaces.\nSame block.\n\n\n\nThird.',
  'Said before any heading.\n\n# Hook\nStop.\n\nStill the hook.\n\n## Offer ##\nBuy.',
  '\n\n  Indented start.\r\n\r\n#1 reason to buy  \n',
];

it('never loses, adds or reorders a word when it cuts a script into chapters', () => {
  const words = (text: string) => text.split(/\s+/).filter(Boolean);
  for (const text of CLIENT_SCRIPTS) {
    const blocks = splitBlocks(text);
    expect(words(joinBlocks(blocks))).toEqual(words(text));
    // Cutting what was joined gives the same chapters: the editor is stable.
    expect(splitBlocks(joinBlocks(blocks))).toEqual(blocks);
    expect(parseScript(text).chapters).toHaveLength(blocks.length);
  }
});
