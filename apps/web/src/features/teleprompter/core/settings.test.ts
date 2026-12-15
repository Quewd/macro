import { expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  NO_DRAFTS,
  parseDrafts,
  parseSettings,
} from './settings';

it('starts from the defaults when nothing or nonsense is saved', () => {
  expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  expect(parseSettings('{oops')).toEqual(DEFAULT_SETTINGS);
  expect(parseDrafts('[]')).toEqual(NO_DRAFTS);
  expect(parseDrafts('{oops')).toEqual(NO_DRAFTS);
});

it('keeps the good values next to a damaged one', () => {
  const saved = {
    speed: 9999,
    fontSize: 120,
    pedal: ['start', 'toggle', 'none'],
  };
  expect(parseSettings(JSON.stringify(saved))).toEqual({
    ...DEFAULT_SETTINGS,
    fontSize: 120,
    pedal: ['start', 'toggle', 'none'],
  });
});
