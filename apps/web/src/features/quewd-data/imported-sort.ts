import { makePersistedState } from '@app/lib/persistence';
import { createRoot, createSignal } from 'solid-js';
import { z } from 'zod';
import { compareNames, type QuewdFile } from './model';

/** How imported files are ordered: by name, type, size or date, either way round. */
export type ImportedSort = {
  by: 'name' | 'owner' | 'type' | 'size' | 'date';
  dir: 'asc' | 'desc';
};

const SORT = z.object({
  by: z.enum(['name', 'owner', 'type', 'size', 'date']),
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
      : // Sizes read biggest first, as in Drive.
        { by, dir: by === 'size' || by === 'date' ? 'desc' : 'asc' }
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
    if (sort.by === 'size')
      return (a.size - b.size) * way || compareNames(a, b);
    if (sort.by === 'date')
      return (
        ((a.modified ?? '') < (b.modified ?? '')
          ? -1
          : (a.modified ?? '') > (b.modified ?? '')
            ? 1
            : 0) * way || compareNames(a, b)
      );
    // Every imported file is the signed-in person's own, so owner order is
    // name order; the choice is kept so the header can show it.
    if (sort.by === 'type')
      return typeOf(a).localeCompare(typeOf(b)) * way || compareNames(a, b);
    return compareNames(a, b) * way;
  };
  return [...files].sort(compare);
}

/** A file size as Drive shows it: 512 KB, 3.4 MB, 1.2 GB. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = value < 10 && unit > 0 ? value.toFixed(1) : Math.round(value);
  return `${Math.max(1, Number(shown))} ${units[unit]}`;
}
