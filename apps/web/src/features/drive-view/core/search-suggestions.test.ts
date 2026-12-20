import { describe, expect, it } from 'vitest';
import {
  matchSearchCandidates,
  type SearchCandidate,
} from './search-suggestions';

const candidate = (
  id: string,
  name: string,
  isFolder = false
): SearchCandidate<string> => ({ id, name, isFolder, item: id });

describe('matchSearchCandidates', () => {
  it('matches names case-insensitively, folders first', () => {
    const found = matchSearchCandidates(
      'hand',
      [
        candidate('f1', 'Handbook.pdf'),
        candidate('d1', 'Old handouts', true),
        candidate('f2', 'Notes'),
      ],
      6
    );
    expect(found.map((match) => match.id)).toEqual(['d1', 'f1']);
  });

  it('lists each item once and stops at the limit', () => {
    const found = matchSearchCandidates(
      'a',
      [
        candidate('1', 'a'),
        candidate('1', 'a'),
        candidate('2', 'ab'),
        candidate('3', 'abc'),
      ],
      2
    );
    expect(found.map((match) => match.id)).toEqual(['1', '2']);
  });

  it('offers nothing for empty words', () => {
    expect(matchSearchCandidates('   ', [candidate('1', 'x')], 6)).toEqual([]);
  });
});
