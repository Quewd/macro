import { describe, expect, it } from 'vitest';
import {
  createSection,
  EMPTY_SECTIONS,
  type SectionsDocument,
} from './conversation-sections';
import {
  createSectionsSync,
  type SaveOutcome,
  type SectionsState,
} from './sections-sync';

function setup(initial: SectionsState) {
  let state: SectionsState | undefined = initial;
  const server = { doc: initial.doc, version: initial.version };
  const log: number[] = [];
  const sync = createSectionsSync({
    read: () => state,
    write: (next) => {
      state = next;
    },
    load: async () => ({ doc: server.doc, version: server.version }),
    save: async (doc, base): Promise<SaveOutcome> => {
      log.push(base);
      if (base !== server.version) return { kind: 'conflict' };
      server.doc = doc;
      server.version += 1;
      return { kind: 'saved', version: server.version };
    },
  });
  return { sync, server, log, local: () => state };
}

const add = (name: string, id: string) => (doc: SectionsDocument) =>
  createSection(doc, name, id).doc;
const names = (doc: SectionsDocument) => doc.sections.map((s) => s.name);

describe('sections sync', () => {
  it('shows an edit at once and saves it', async () => {
    const { sync, server, local } = setup({ doc: EMPTY_SECTIONS, version: 0 });
    sync.update(add('Work', 'w'));
    expect(names(local()!.doc)).toEqual(['Work']);
    await sync.settled();
    expect(names(server.doc)).toEqual(['Work']);
    expect(local()?.version).toBe(1);
    expect(sync.unsaved()).toBe(0);
  });

  it('saves edits made in a row, in order, one request at a time', async () => {
    const { sync, server, log } = setup({ doc: EMPTY_SECTIONS, version: 0 });
    sync.update(add('A', 'a'));
    sync.update(add('B', 'b'));
    sync.update(add('C', 'c'));
    await sync.settled();
    expect(names(server.doc)).toEqual(['A', 'B', 'C']);
    expect(log).toEqual([0, 1]);
  });

  it("on a conflict, keeps the other device's change and its own", async () => {
    const { sync, server, local } = setup({ doc: EMPTY_SECTIONS, version: 0 });
    // Another device saved first.
    server.doc = createSection(EMPTY_SECTIONS, 'Elsewhere', 'e').doc;
    server.version = 1;
    sync.update(add('Mine', 'm'));
    await sync.settled();
    expect(names(server.doc)).toEqual(['Elsewhere', 'Mine']);
    expect(names(local()!.doc)).toEqual(['Elsewhere', 'Mine']);
    expect(sync.unsaved()).toBe(0);
  });

  it('ignores an edit that changes nothing and does nothing before the first load', async () => {
    const { sync, log } = setup({ doc: EMPTY_SECTIONS, version: 0 });
    sync.update((doc) => doc);
    await sync.settled();
    expect(log).toEqual([]);

    const idle = createSectionsSync({
      read: () => undefined,
      write: () => {},
      load: async () => undefined,
      save: async () => ({ kind: 'failed' }),
    });
    idle.update(add('X', 'x'));
    expect(idle.unsaved()).toBe(0);
  });

  it('gives up quietly when the save fails and keeps the edit shown', async () => {
    let state: SectionsState | undefined = { doc: EMPTY_SECTIONS, version: 0 };
    const sync = createSectionsSync({
      read: () => state,
      write: (next) => {
        state = next;
      },
      load: async () => state,
      save: async () => ({ kind: 'failed' }),
    });
    sync.update(add('Work', 'w'));
    await sync.settled();
    expect(names(state!.doc)).toEqual(['Work']);
    expect(sync.unsaved()).toBe(1);
  });
});
