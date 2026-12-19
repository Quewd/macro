import { describe, expect, it } from 'vitest';
import { mergeVocabulary, reconcileVocabulary } from './vocabulary-sync';

const v = (dictionary: string, snippets = '') => ({ dictionary, snippets });

describe('mergeVocabulary', () => {
  it('keeps every dictionary word once, account words first', () => {
    expect(
      mergeVocabulary(v('Quewd\nOpenWhispr'), v('openwhispr\nKubernetes'))
    ).toEqual(v('Quewd\nOpenWhispr\nKubernetes'));
  });

  it('keeps one snippet per trigger and lets the account win a clash', () => {
    const merged = mergeVocabulary(
      v('', 'my email => a@x.com\ncal => cal.com/a'),
      v('', 'MY EMAIL => old@x.com\nsig => Thanks, Eric')
    );
    expect(merged.snippets).toBe(
      'my email => a@x.com\ncal => cal.com/a\nsig => Thanks, Eric'
    );
  });

  it('is empty when both are', () => {
    expect(mergeVocabulary(v(''), v(''))).toEqual(v(''));
  });
});

describe('reconcileVocabulary', () => {
  it('first sync with an empty account pushes what is on this device', () => {
    expect(reconcileVocabulary({ remote: v(''), local: v('Quewd') })).toEqual({
      push: v('Quewd'),
    });
  });

  it('first sync on a fresh device adopts the account words', () => {
    expect(reconcileVocabulary({ remote: v('Quewd'), local: v('') })).toEqual({
      adopt: v('Quewd'),
    });
  });

  it('first sync with both merges, adopts and pushes', () => {
    expect(
      reconcileVocabulary({ remote: v('Quewd'), local: v('Eric') })
    ).toEqual({ adopt: v('Quewd\nEric'), push: v('Quewd\nEric') });
  });

  it('does nothing when they already match', () => {
    expect(
      reconcileVocabulary({ remote: v('Quewd'), local: v('Quewd') })
    ).toEqual({});
  });

  it('pushes a local edit once synced', () => {
    expect(
      reconcileVocabulary({
        remote: v('Quewd'),
        local: v('Quewd\nEric'),
        synced: v('Quewd'),
      })
    ).toEqual({ push: v('Quewd\nEric') });
  });

  it('adopts a change made on another device when there is no local edit', () => {
    expect(
      reconcileVocabulary({
        remote: v('Quewd\nEric'),
        local: v('Quewd'),
        synced: v('Quewd'),
      })
    ).toEqual({ adopt: v('Quewd\nEric') });
  });

  it('merges when both sides changed since the last sync', () => {
    expect(
      reconcileVocabulary({
        remote: v('Quewd\nA'),
        local: v('Quewd\nB'),
        synced: v('Quewd'),
      })
    ).toEqual({ adopt: v('Quewd\nA\nB'), push: v('Quewd\nA\nB') });
  });
});
