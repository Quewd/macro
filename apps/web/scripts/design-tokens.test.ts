import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The list surface is one decision, made once in index.css (Eric 2026-12-19:
 * the Assets column header was a different colour from its rows). These
 * checks keep the header and rows tied together so no theme or page can split
 * them again.
 */
const CSS = readFileSync(resolve(__dirname, '../src/index.css'), 'utf8');
const THEMES = resolve(__dirname, '../src/features/theme/themes');

const declared = (name: string) =>
  [...CSS.matchAll(new RegExp(`${name}:\\s*([^;]+);`, 'g'))].map((match) =>
    match[1].trim()
  );

describe('list surface tokens', () => {
  it('paints the column header with the row colour, by definition', () => {
    expect(declared('--color-list-header')).toEqual(['var(--color-list-row)']);
  });

  it('paints rows with the list surface, which is the panel', () => {
    expect(declared('--color-list-row')).toEqual(['var(--color-list)']);
    expect(declared('--color-list')).toEqual(['var(--color-panel)']);
  });

  it('lets no theme set the header or rows apart from the list', () => {
    for (const file of readdirSync(THEMES)) {
      const source = readFileSync(resolve(THEMES, file), 'utf8');
      expect(source, file).not.toMatch(/['"]list-(header|row)['"]\s*:/);
    }
  });

  it('builds row states over the row colour, so they stay opaque', () => {
    for (const name of [
      '--color-list-row-hover',
      '--color-row-press',
      '--color-row-selected',
    ]) {
      const [value] = declared(name);
      expect(value, name).toContain('var(--color-list-row)');
    }
  });
});
