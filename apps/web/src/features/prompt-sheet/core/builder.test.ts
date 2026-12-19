import { describe, expect, it } from 'vitest';
import {
  BUILDER_LOOKS,
  BUILDER_PANELS,
  buildPrompt,
  recommendLook,
} from './builder';
import { FIELD_DEFS } from './field-defs';

describe('buildPrompt', () => {
  it('is empty with no words and no settings', () => {
    expect(buildPrompt({ text: '', fields: {}, model: 'seedance' })).toBe('');
  });

  it('keeps the user words first and adds the chosen settings after them', () => {
    const prompt = buildPrompt({
      text: 'A runner crosses a bridge at dawn',
      fields: BUILDER_LOOKS['Handheld UGC'],
      model: 'seedance',
    });
    const lines = prompt.split('\n');
    expect(lines[0]).toBe('A runner crosses a bridge at dawn');
    expect(prompt.toLowerCase()).toContain('handheld');
    expect(prompt.length).toBeGreaterThan(lines[0].length + 20);
  });

  it('is deterministic for the same input', () => {
    const input = {
      text: 'A watch on marble',
      fields: BUILDER_LOOKS['Product detail'],
      model: 'kling' as const,
    };
    expect(buildPrompt(input)).toBe(buildPrompt(input));
  });
});

describe('recommendLook', () => {
  it('picks a starting setup from the words', () => {
    expect(recommendLook('flat lay of a coffee set')).toBe('Overhead');
    expect(recommendLook('creator unboxing a gift')).toBe('Handheld UGC');
    expect(recommendLook('a quiet field')).toBe('');
  });
});

describe('builder catalogue', () => {
  it('names only settings that exist', () => {
    const known = new Set<string>(FIELD_DEFS.map((def) => def.id));
    const named = [
      ...Object.values(BUILDER_PANELS).flat(),
      ...Object.values(BUILDER_LOOKS).flatMap((look) => Object.keys(look)),
    ];
    expect(named.filter((id) => !known.has(id))).toEqual([]);
  });
});
