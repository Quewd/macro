import { describe, expect, it } from 'vitest';
import { isEmptyBody, splitQuipText } from './text';

describe('splitQuipText', () => {
  it('finds tags, mentions and links at the start of words', () => {
    expect(
      splitQuipText(
        'Hi @Ana_Lee, see https://quewd.com/x. #Rust and x#no a@bar'
      )
    ).toEqual([
      { type: 'text', value: 'Hi ' },
      { type: 'mention', value: 'ana_lee' },
      { type: 'text', value: ', see ' },
      { type: 'link', value: 'https://quewd.com/x' },
      { type: 'text', value: '. ' },
      { type: 'tag', value: 'rust' },
      { type: 'text', value: ' and x#no a@bar' },
    ]);
  });

  it('leaves numbers and short handles alone', () => {
    expect(splitQuipText('#2024 @bo')).toEqual([
      { type: 'text', value: '#2024 @bo' },
    ]);
  });
});

describe('isEmptyBody', () => {
  it('treats the stand-in for picture-only quips as empty', () => {
    expect(isEmptyBody('​')).toBe(true);
    expect(isEmptyBody('hi')).toBe(false);
  });
});
