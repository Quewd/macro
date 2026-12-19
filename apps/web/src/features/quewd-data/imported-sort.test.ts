import { beforeEach, expect, it } from 'vitest';
import {
  importedSort,
  setImportedSort,
  sortBy,
  sortQuewdFiles,
} from './imported-sort';

const file = (name: string, size: number, type: string) => ({
  id: name,
  name,
  size,
  type,
});
const files = [
  file('b 10.mov', 900, 'Video'),
  file('a 2.png', 50, 'Image'),
  file('a 10.png', 5000, 'Image'),
  file('c.pdf', 50, 'PDF'),
];
const typeOf = (f: { type: string }) => f.type;
const names = (list: { name: string }[]) => list.map((f) => f.name);

beforeEach(() => setImportedSort({ by: 'name', dir: 'asc' }));

it('sorts by name with numbers by value, either way round', () => {
  expect(names(sortQuewdFiles(files, importedSort(), typeOf))).toEqual([
    'a 2.png',
    'a 10.png',
    'b 10.mov',
    'c.pdf',
  ]);
  sortBy('name');
  expect(names(sortQuewdFiles(files, importedSort(), typeOf))).toEqual([
    'c.pdf',
    'b 10.mov',
    'a 10.png',
    'a 2.png',
  ]);
});

it('sorts by date created newest first, ties by name', () => {
  sortBy('created');
  expect(importedSort()).toEqual({ by: 'created', dir: 'desc' });
  const dated = files.map((file, i) => ({
    ...file,
    created: `2026-01-0${i + 1}`,
    modified: `2026-02-0${4 - i}`,
  }));
  expect(names(sortQuewdFiles(dated, importedSort(), typeOf))).toEqual(
    [...dated].reverse().map((file) => file.name)
  );
  sortBy('date');
  expect(names(sortQuewdFiles(dated, importedSort(), typeOf))).toEqual(
    dated.map((file) => file.name)
  );
});

it('sorts by type, ties by name', () => {
  sortBy('type');
  expect(names(sortQuewdFiles(files, importedSort(), typeOf))).toEqual([
    'a 2.png',
    'a 10.png',
    'c.pdf',
    'b 10.mov',
  ]);
});

it('keeps the choice for the next visit', () => {
  sortBy('created');
  expect(JSON.parse(localStorage.getItem('quewd:assets-sort') ?? '')).toEqual({
    by: 'created',
    dir: 'desc',
  });
});
