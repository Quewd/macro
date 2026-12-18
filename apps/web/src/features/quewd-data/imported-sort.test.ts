import { beforeEach, expect, it } from 'vitest';
import {
  formatFileSize,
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

it('sorts by size biggest first, ties by name', () => {
  sortBy('size');
  expect(importedSort()).toEqual({ by: 'size', dir: 'desc' });
  expect(names(sortQuewdFiles(files, importedSort(), typeOf))).toEqual([
    'a 10.png',
    'b 10.mov',
    'a 2.png',
    'c.pdf',
  ]);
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
  sortBy('size');
  expect(JSON.parse(localStorage.getItem('quewd:assets-sort') ?? '')).toEqual({
    by: 'size',
    dir: 'desc',
  });
});

it('shows sizes the way Drive does', () => {
  expect(formatFileSize(0)).toBe('—');
  expect(formatFileSize(500)).toBe('1 KB');
  expect(formatFileSize(512 * 1024)).toBe('512 KB');
  expect(formatFileSize(3.4 * 1024 * 1024)).toBe('3.4 MB');
  expect(formatFileSize(1.25 * 1024 ** 3)).toBe('1.3 GB');
  expect(formatFileSize(40 * 1024 ** 3)).toBe('40 GB');
});
