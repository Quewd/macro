import { describe, expect, it } from 'vitest';
import {
  BUILDER_LOOKS,
  BUILDER_PANELS,
  buildPrompt,
  describeReference,
  recommendLook,
  sampleImage,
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

describe('references', () => {
  it('adds one sentence per reference between the words and the settings', () => {
    const prompt = buildPrompt({
      text: 'A runner at dawn',
      fields: BUILDER_LOOKS['Handheld UGC'],
      model: 'seedance',
      references: [{ role: 'Subject' }, { role: 'Motion' }],
    });
    const lines = prompt.split('\n');
    expect(lines[0]).toBe('A runner at dawn');
    expect(lines[1]).toBe(
      'Reference 1 — Preserve the subject’s appearance and proportions.'
    );
    expect(lines[2]).toBe(
      'Reference 2 — Follow the reference camera movement and pacing.'
    );
  });

  it('uses what was measured for palette, framing and lighting', () => {
    const sample = {
      palette: ['#112233', '#ffffff'],
      light: 'dark' as const,
      tone: 'muted' as const,
      aspect: 'portrait' as const,
    };
    expect(describeReference({ role: 'Palette', sample }, 0)).toBe(
      'Reference 1 — Use a muted palette based on #112233, #ffffff.'
    );
    expect(describeReference({ role: 'Framing', sample }, 1)).toContain(
      'Use its portrait composition.'
    );
    expect(describeReference({ role: 'Lighting', sample }, 2)).toContain(
      'Keep the dark tonal range.'
    );
  });

  it('takes at most four references', () => {
    const prompt = buildPrompt({
      text: 'x',
      fields: {},
      model: 'seedance',
      references: Array.from({ length: 6 }, () => ({
        role: 'Subject' as const,
      })),
    });
    expect(
      prompt.split('\n').filter((l) => l.startsWith('Reference'))
    ).toHaveLength(4);
  });
});

describe('sampleImage', () => {
  it('reads a bright vivid landscape frame', () => {
    const pixels = new Uint8ClampedArray(4 * 4);
    for (let i = 0; i < 4; i += 1) pixels.set([250, 30, 30, 255], i * 4);
    const sample = sampleImage(pixels, 4, 1);
    expect(sample.palette[0]).toBe('#fa1e1e');
    expect(sample.tone).toBe('vivid');
    expect(sample.aspect).toBe('landscape');
  });

  it('refuses a frame with nothing visible', () => {
    expect(() => sampleImage(new Uint8ClampedArray(8), 2, 1)).toThrow();
  });
});
