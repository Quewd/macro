import { expect, it } from 'vitest';
import {
  countWords,
  hasScript,
  parseScript,
  scriptTitle,
  shownLine,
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

it('has no chapters for a single paragraph or a hashtag', () => {
  expect(parseScript('One paragraph only.').chapters).toEqual([]);
  expect(parseScript('#1 reason to buy').chapters).toEqual([]);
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
