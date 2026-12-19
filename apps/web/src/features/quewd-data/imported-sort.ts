import { makePersistedState } from '@app/lib/persistence';
import { createRoot, createSignal } from 'solid-js';
import { z } from 'zod';
import { compareNames, type QuewdFile } from './model';

/** How imported files are ordered: by name, type, date created or date modified, either way round. */
export type ImportedSort = {
  by: 'name' | 'owner' | 'type' | 'date' | 'created';
  dir: 'asc' | 'desc';
};

const SORT = z.object({
  by: z.enum(['name', 'owner', 'type', 'date', 'created']),
  dir: z.enum(['asc', 'desc']),
});
const KEY = 'quewd:assets-sort';
const DEFAULT: ImportedSort = { by: 'name', dir: 'asc' };

const [importedSort, setImportedSort] = createRoot(() =>
  makePersistedState(createSignal<ImportedSort>(DEFAULT), {
    storages: {
      restore: () => {
        try {
          const parsed = SORT.safeParse(
            JSON.parse(localStorage.getItem(KEY) ?? 'null')
          );
          return parsed.success ? parsed.data : undefined;
        } catch {
          return undefined;
        }
      },
      write: (value) => localStorage.setItem(KEY, JSON.stringify(value)),
    },
  })
);

export { importedSort, setImportedSort };

/** A column's header was clicked: sort by it, or turn it round if it already sorts. */
export function sortBy(by: ImportedSort['by']) {
  setImportedSort((current) =>
    current.by === by
      ? { by, dir: current.dir === 'asc' ? 'desc' : 'asc' }
      : // Dates read newest first, as in Drive.
        { by, dir: by === 'date' || by === 'created' ? 'desc' : 'asc' }
  );
}

/** The files in `sort` order; ties fall back to the name, so the order is stable. */
export function sortQuewdFiles(
  files: readonly QuewdFile[],
  sort: ImportedSort,
  typeOf: (file: QuewdFile) => string
): QuewdFile[] {
  const way = sort.dir === 'asc' ? 1 : -1;
  const compare = (a: QuewdFile, b: QuewdFile) => {
    if (sort.by === 'date' || sort.by === 'created') {
      const key = sort.by === 'date' ? 'modified' : 'created';
      const [x, y] = [a[key] ?? '', b[key] ?? ''];
      return (x < y ? -1 : x > y ? 1 : 0) * way || compareNames(a, b);
    }
    // Every imported file is the signed-in person's own, so owner order is
    // name order; the choice is kept so the header can show it.
    if (sort.by === 'type')
      return typeOf(a).localeCompare(typeOf(b)) * way || compareNames(a, b);
    return compareNames(a, b) * way;
  };
  return [...files].sort(compare);
}
