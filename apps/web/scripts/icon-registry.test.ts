import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const REGISTRY = readFileSync(
  resolve(import.meta.dirname, '../src/components/ui/icons.ts'),
  'utf8'
);
const ENTRIES = [
  ...REGISTRY.matchAll(/^export const (\w+) = (\w+);$/gm),
].map(([, meaning, glyph]) => ({ meaning, glyph }));
const SOURCES = new Map(
  [...REGISTRY.matchAll(/^import (\w+) from '([^']+)';$/gm)].map(
    ([, name, path]) => [name, path]
  )
);

it('registers the meanings Assets, Quew and the shell use', () => {
  const meanings = ENTRIES.map((entry) => entry.meaning);
  for (const meaning of [
    'FolderIcon',
    'FileIcon',
    'TaskIcon',
    'ProjectIcon',
    'ChannelIcon',
    'ChatIcon',
    'IQIcon',
    'ShareIcon',
    'DownloadIcon',
    'StarIcon',
    'TrashIcon',
    'FilterIcon',
    'SortIcon',
    'SettingsIcon',
    'NewIcon',
  ])
    expect(meanings).toContain(meaning);
});

it('gives every meaning its own glyph, so a glyph means one thing', () => {
  const byGlyph = new Map<string, string[]>();
  for (const { meaning, glyph } of ENTRIES) {
    const key = SOURCES.get(glyph) ?? glyph;
    byGlyph.set(key, [...(byGlyph.get(key) ?? []), meaning]);
  }
  const shared = [...byGlyph].filter(([, meanings]) => meanings.length > 1);
  expect(shared).toEqual([]);
});
