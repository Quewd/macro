import { describe, expect, test } from 'vitest';
import { sharedLeafFilter, sharedLeafStray } from '../vite.base';

type Info = Parameters<typeof sharedLeafFilter>[0];

function graph(
  modules: Record<
    string,
    { imports?: string[]; importers?: number; lazy?: boolean; bytes?: number }
  >
): Info {
  return (id) => {
    const module = modules[id];
    if (!module) return null;
    return {
      importedIds: module.imports ?? [],
      importers: Array<string>(module.importers ?? 2).fill('user'),
      dynamicImporters: module.lazy ? ['view'] : [],
      dynamicallyImportedIds: [],
      code: 'x'.repeat(module.bytes ?? 100),
    };
  };
}

const startup = (id: string) => id.startsWith('startup');

describe('sharedLeafFilter', () => {
  const info = graph({
    'icon.svg': { imports: ['startup.ts'] },
    'helper.ts': { imports: ['icon.svg'] },
    'startup.ts': {},
    'view.tsx': { lazy: true },
    'styled.ts': { imports: ['look.css'] },
    'look.css': {},
    'uses-view.ts': { imports: ['view.tsx'] },
    'once.ts': { importers: 1 },
    'big.ts': { bytes: 10_000 },
    'uses-big.ts': { imports: ['big.ts'] },
    'a.ts': { imports: ['b.ts'] },
    'b.ts': { imports: ['a.ts'] },
  });
  const fits = sharedLeafFilter(info, startup);

  test('moves small shared modules that only need startup code', () => {
    expect(['icon.svg', 'helper.ts'].map(fits)).toEqual([true, true]);
  });

  // Must not break: a chunk that imports lazy code can close an import cycle,
  // and the screen that needs it then fails to load.
  test('leaves anything that reaches code outside startup where it is', () => {
    const stays = [
      'startup.ts',
      'view.tsx',
      'styled.ts',
      'uses-view.ts',
      'once.ts',
      'big.ts',
      'uses-big.ts',
      'a.ts',
      'b.ts',
    ];
    expect(stays.filter(fits)).toEqual([]);
  });
});

describe('sharedLeafStray', () => {
  const chunk = (
    name: string,
    imports: string[],
    isEntry = false
  ): Parameters<typeof sharedLeafStray>[0][number] => ({
    fileName: `${name}.js`,
    name,
    isEntry,
    imports,
  });
  const app = chunk('app', ['vendor.js'], true);
  const vendor = chunk('vendor', []);

  test('accepts a shared chunk that imports startup and shared chunks', () => {
    const chunks = [
      app,
      vendor,
      chunk('shared-leaf', ['vendor.js', 'shared-leaf2.js']),
      chunk('shared-leaf2', []),
    ];
    expect(sharedLeafStray(chunks)).toBeNull();
  });

  test('reports a shared chunk that imports lazy code', () => {
    const chunks = [
      app,
      vendor,
      chunk('view', []),
      chunk('shared-leaf', ['view.js']),
    ];
    expect(sharedLeafStray(chunks)).toBe('view.js');
  });
});
