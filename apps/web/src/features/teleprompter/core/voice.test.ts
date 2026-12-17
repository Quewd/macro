import { expect, it } from 'vitest';
import type { StageLayout } from './stage';
import {
  followWords,
  positionOfWord,
  scriptWords,
  wordAt,
  wordsOf,
} from './voice';

const lines = [
  '# Hook',
  'Stop scrolling, this is for you.',
  '',
  'If you want more jobs, this is it.',
];
const words = scriptWords(lines);

it('reads the words out loud, not the chapter names or punctuation', () => {
  expect(words.slice(0, 3).map((w) => w.word)).toEqual([
    'stop',
    'scrolling',
    'this',
  ]);
  expect(wordsOf("It's FREE!")).toEqual(['its', 'free']);
});

it('follows what is said, forwards only', () => {
  expect(followWords(words, ['stop'], 0)).toBe(1);
  expect(followWords(words, ['stop', 'scrolling'], 1)).toBe(2);
  // Two words in a row find a place further on; a lone word doesn't jump.
  expect(followWords(words, ['more', 'jobs'], 2)).toBe(11);
  expect(followWords(words, ['jobs'], 2)).toBe(2);
  expect(followWords(words, ['stop', 'scrolling'], 8)).toBe(8);
  expect(followWords(words, ['banana'], 3)).toBe(3);
  expect(followWords(words, [], 3)).toBe(3);
});

it('finds the row of a word and the word on a row', () => {
  const layout: StageLayout = {
    tops: [0, 100, 300, 400],
    heights: [100, 200, 100, 200],
    end: 500,
  };
  expect(positionOfWord(words[0], layout, 100)).toBe(100);
  expect(positionOfWord(words[5], layout, 100)).toBe(200);
  expect(wordAt(words, layout, 0, 100)).toBe(0);
  expect(words[wordAt(words, layout, 400, 100)].line).toBe(3);
});
