import { describe, expect, it } from 'vitest';
import {
  applyVocabulary,
  parseDictionary,
  parseSnippets,
  speechLanguage,
} from './vocabulary';

describe('applyVocabulary dictionary', () => {
  const dictionary = ['Quewd', 'OpenWhispr', 'Cherish Anderson'];

  it('fixes the spelling of listed words, case and spacing aside', () => {
    expect(
      applyVocabulary('send it to quewd and open whispr', { dictionary })
    ).toBe('send it to Quewd and OpenWhispr');
    expect(
      applyVocabulary('ask cherish anderson about open-whispr', { dictionary })
    ).toBe('ask Cherish Anderson about OpenWhispr');
  });

  it('only whole words: a longer word that contains one is left alone', () => {
    expect(applyVocabulary('the quewds and requewd', { dictionary })).toBe(
      'the quewds and requewd'
    );
  });

  it('leaves text alone when the list is empty', () => {
    expect(applyVocabulary('hello there', { dictionary: [] })).toBe(
      'hello there'
    );
  });

  it('is safe with regex characters in a word', () => {
    expect(applyVocabulary('use c++ now', { dictionary: ['C++'] })).toBe(
      'use C++ now'
    );
  });
});

describe('applyVocabulary snippets', () => {
  const snippets = [{ trigger: 'cal link', text: 'https://cal.com/eric/30' }];

  it('replaces a spoken trigger with its text', () => {
    expect(
      applyVocabulary('book me here, cal link, thanks', { snippets })
    ).toBe('book me here, https://cal.com/eric/30, thanks');
  });

  it('ignores the trigger as part of another word', () => {
    expect(applyVocabulary('the decal linkage', { snippets })).toBe(
      'the decal linkage'
    );
  });

  it('keeps replacement text exactly, including dollar signs', () => {
    expect(
      applyVocabulary('price line', {
        snippets: [{ trigger: 'price line', text: 'Total: $& $1 done' }],
      })
    ).toBe('Total: $& $1 done');
  });
});

describe('parsing the settings text', () => {
  it('splits words on lines and commas, trims, drops empties and repeats', () => {
    expect(parseDictionary('Quewd, OpenWhispr\n\n quewd \nCherish')).toEqual([
      'Quewd',
      'OpenWhispr',
      'Cherish',
    ]);
  });
  it('reads trigger => text lines', () => {
    expect(
      parseSnippets('cal link => https://x.y\nbad line\nsig=>Best,\nEric')
    ).toEqual([
      { trigger: 'cal link', text: 'https://x.y' },
      { trigger: 'sig', text: 'Best,' },
    ]);
  });
});

describe('speechLanguage', () => {
  it('follows the browser when auto, else the pick', () => {
    expect(speechLanguage('auto', 'fr-FR')).toBe('fr-FR');
    expect(speechLanguage('de-DE', 'en-US')).toBe('de-DE');
    expect(speechLanguage('auto', '')).toBe('en-US');
  });
});
