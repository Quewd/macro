import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IQ_LOOK,
  iqActivity,
  parseIQLook,
  withCharacter,
  withStyle,
} from './look';

describe('a saved look', () => {
  it('keeps a valid pick', () => {
    expect(
      parseIQLook({ character: 'floater', style: 'floater-glass' })
    ).toEqual({
      character: 'floater',
      style: 'floater-glass',
    });
  });

  it('reads the old mascot, junk and nothing as the default', () => {
    for (const raw of [
      { character: 'W', form: 'head', face: 0, gear: [], animal: 'none' },
      'core',
      null,
      undefined,
      42,
    ]) {
      expect(parseIQLook(raw)).toEqual(DEFAULT_IQ_LOOK);
    }
  });

  it('never pairs a character with the other character’s style', () => {
    expect(parseIQLook({ character: 'orb', style: 'floater-flat' })).toEqual({
      character: 'orb',
      style: 'core',
    });
  });
});

describe('picking', () => {
  it('a new character starts on its first style', () => {
    expect(withCharacter(DEFAULT_IQ_LOOK, 'floater')).toEqual({
      character: 'floater',
      style: 'floater-3d',
    });
  });

  it('a style of another character changes nothing', () => {
    expect(withStyle(DEFAULT_IQ_LOOK, 'floater-comic')).toEqual(
      DEFAULT_IQ_LOOK
    );
    expect(withStyle(DEFAULT_IQ_LOOK, 'liquid').style).toBe('liquid');
  });
});

describe('what iQ is doing', () => {
  const quiet = { listening: false, speaking: false, writing: false };

  it('idles with nothing going on', () => {
    expect(iqActivity(quiet)).toBe('idle');
  });

  it('listens while the mic is open, even mid-reply', () => {
    expect(iqActivity({ listening: true, speaking: true, writing: true })).toBe(
      'listen'
    );
  });

  it('talks while a reply is spoken, types while one is written', () => {
    expect(iqActivity({ ...quiet, speaking: true, writing: true })).toBe(
      'talk'
    );
    expect(iqActivity({ ...quiet, writing: true })).toBe('type');
  });
});
