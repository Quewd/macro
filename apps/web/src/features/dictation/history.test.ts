import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearDictationHistory,
  dictationHistory,
  MAX_HISTORY,
  recordDictation,
  removeDictation,
  setDictationHistoryOn,
} from './history';

beforeEach(() => {
  localStorage.clear();
  clearDictationHistory();
  setDictationHistoryOn(true);
});

describe('dictation history', () => {
  it('records nothing until turned on', () => {
    setDictationHistoryOn(false);
    recordDictation('hello', 'plain');
    expect(dictationHistory()).toEqual([]);
  });

  it('keeps newest first, with the mode', () => {
    recordDictation('one', 'plain');
    recordDictation('two', 'yap');
    expect(dictationHistory().map((e) => [e.text, e.mode])).toEqual([
      ['two', 'yap'],
      ['one', 'plain'],
    ]);
  });

  it('ignores blank text and caps the list', () => {
    recordDictation('   ', 'plain');
    for (let i = 0; i < MAX_HISTORY + 5; i++) recordDictation(`n${i}`, 'plain');
    expect(dictationHistory()).toHaveLength(MAX_HISTORY);
    expect(dictationHistory()[0]?.text).toBe(`n${MAX_HISTORY + 4}`);
  });

  it('removes one entry and clears all', () => {
    recordDictation('a', 'plain');
    recordDictation('b', 'plain');
    const id = dictationHistory()[0]?.id ?? '';
    removeDictation(id);
    expect(dictationHistory().map((e) => e.text)).toEqual(['a']);
    clearDictationHistory();
    expect(dictationHistory()).toEqual([]);
  });

  it('turning it off erases what was kept', () => {
    recordDictation('private', 'plain');
    setDictationHistoryOn(false);
    expect(dictationHistory()).toEqual([]);
  });
});
