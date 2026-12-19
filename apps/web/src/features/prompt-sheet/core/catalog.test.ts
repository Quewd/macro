import { describe, expect, it } from 'vitest';

import {
  BANNED_TOKENS,
  CATALOG,
  derivePhrase,
  findOption,
  getField,
  phraseFor,
  renderField,
} from './catalog';
import { FIELD_DEFS } from './field-defs';
import { PHRASE_OVERRIDES, TEMPLATE_OVERRIDES } from './phrases';
import schema from './schema.json';

interface SchemaNode {
  type?: string;
  enum?: string[];
  items?: { enum?: string[] };
  properties?: Record<string, SchemaNode>;
  'x-quewd'?: unknown;
}

/** Every field leaf of the schema's four stages, in schema order. */
function schemaFields(): Array<{ id: string; options: string[] }> {
  const out: Array<{ id: string; options: string[] }> = [];
  const root = schema.properties as unknown as Record<string, SchemaNode>;
  const walk = (node: SchemaNode, id: string) => {
    if (node.properties && !node['x-quewd']) {
      for (const [key, child] of Object.entries(node.properties))
        walk(child, key);
      return;
    }
    out.push({ id, options: node.enum ?? node.items?.enum ?? [] });
  };
  for (const stage of ['shot', 'rig', 'post', 'out']) {
    for (const group of Object.values(root[stage]?.properties ?? {})) {
      for (const [key, child] of Object.entries(group.properties ?? {}))
        walk(child, key);
    }
  }
  return out;
}

describe('catalogue covers the schema', () => {
  const fields = schemaFields();

  it('has every field and option of schema.json (219 fields, 1,187 options after SPEC-ADDITIONS)', () => {
    expect(fields).toHaveLength(219);
    expect(fields.reduce((n, f) => n + f.options.length, 0)).toBe(1187);
    expect(CATALOG).toHaveLength(219);
    expect(CATALOG.reduce((n, f) => n + f.optionEntries.length, 0)).toBe(1187);
  });

  it('the generated field definitions match schema.json exactly (run scripts/generate-prompt-sheet-types.mjs when this fails)', () => {
    expect(FIELD_DEFS.map((d) => d.id)).toEqual(fields.map((f) => f.id));
    for (const [index, def] of FIELD_DEFS.entries()) {
      expect([...def.options]).toEqual(fields[index]?.options);
    }
  });

  it('field ids are unique', () => {
    expect(new Set(CATALOG.map((f) => f.id)).size).toBe(CATALOG.length);
  });

  it('every option has a label and a non-empty phrase', () => {
    for (const field of CATALOG) {
      for (const entry of field.optionEntries) {
        expect(entry.label.trim().length).toBeGreaterThan(0);
        expect(entry.phrase.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('every phrase has no em dash, en dash or banned token', () => {
    for (const field of CATALOG) {
      for (const entry of field.optionEntries) {
        expect(entry.phrase).not.toMatch(/[–—]/);
        for (const banned of BANNED_TOKENS)
          expect(entry.phrase).not.toMatch(banned);
      }
      if (field.wording) {
        expect(field.wording).not.toMatch(/[–—]/);
        for (const banned of BANNED_TOKENS)
          expect(field.wording).not.toMatch(banned);
      }
    }
    for (const template of Object.values(TEMPLATE_OVERRIDES)) {
      expect(template).not.toMatch(/[–—]/);
    }
  });

  it('every explicit phrase override points at a real field and option', () => {
    for (const [id, phrases] of Object.entries(PHRASE_OVERRIDES)) {
      const field = CATALOG.find((f) => f.id === id);
      expect(field).toBeDefined();
      for (const label of Object.keys(phrases ?? {})) {
        expect(field?.options.includes(label)).toBe(true);
      }
    }
  });

  it("an option phrase never keeps parentheses or the label's own commas unless it was written by hand", () => {
    for (const field of CATALOG) {
      for (const entry of field.optionEntries) {
        if (entry.derived) {
          expect(entry.phrase).not.toMatch(/[(),]/);
        }
      }
    }
  });
});

describe('derived phrases (COMPILE-RULES section 2)', () => {
  it('removes parentheses, turns commas into spaces and lowercases the first letter', () => {
    expect(derivePhrase('Sony FX6 (documentary-clean, slightly cool)')).toBe(
      'Sony FX6'
    );
    expect(derivePhrase('Soft, diffused')).toBe('soft diffused');
    expect(derivePhrase('Natural and unforced')).toBe('natural and unforced');
    expect(derivePhrase('ARRI Alexa 35 (clean)')).toBe('ARRI Alexa 35');
    expect(derivePhrase('Rembrandt (triangle of light)')).toBe('Rembrandt');
  });

  it('matches the worked examples for the explicit phrases', () => {
    expect(phraseFor('cam_aperture', 'f/2.8')).toBe(
      'aperture f/2.8, shallow depth of field'
    );
    expect(phraseFor('lt_kelvin', '5600 K daylight')).toBe(
      'daylight-balanced, about 5600 K'
    );
    expect(
      phraseFor('cam_body', 'Sony FX6 (documentary-clean, slightly cool)')
    ).toBe('shot on a Sony FX6');
    expect(phraseFor('cam_nd', 'ND 0.9 (3 stops)')).toBe(
      'in bright light, shot wide open with a natural 180-degree shutter: shallow depth of field, soft background, natural motion blur'
    );
  });

  it('applies wording templates and leaves free text verbatim', () => {
    expect(renderField('subj_top', 'White crew-neck tee')).toBe(
      'wearing a plain white crew-neck tee'
    );
    expect(renderField('subj_prop', 'a coffee mug')).toBe(
      'holding a coffee mug'
    );
    expect(renderField('cam_height_cm', 65)).toBe('camera elevated 65 cm');
    expect(renderField('env_dress', ['Bookshelf', 'Plants'])).toBe(
      'with bookshelf, plants behind'
    );
    expect(renderField('st_real', true)).toBe(getField('st_real').wording);
  });

  it('looks up options by label', () => {
    expect(findOption('cam_size', 'Close-up')?.phrase).toBe(
      'a close-up on the face'
    );
    expect(findOption('cam_size', 'Nope')).toBeUndefined();
  });
});
