/**
 * Keeps the user's sections document in step with the server.
 *
 * Edits apply at once and are saved in order, one request at a time. A save
 * made on a stale version is refused; the engine then reloads the server's
 * copy, replays the edits not yet saved onto it, and tries again, so two
 * devices editing at once keep both sets of changes.
 */
import type { SectionsDocument } from './conversation-sections';

export type SectionsState = { doc: SectionsDocument; version: number };

export type SaveOutcome =
  | { kind: 'saved'; version: number }
  | { kind: 'conflict' }
  | { kind: 'failed' };

export type SectionsSyncDeps = {
  /** The current state, or undefined before the first load. */
  read: () => SectionsState | undefined;
  write: (state: SectionsState) => void;
  load: () => Promise<SectionsState | undefined>;
  save: (doc: SectionsDocument, baseVersion: number) => Promise<SaveOutcome>;
};

const MAX_ATTEMPTS = 4;

type Edit = (doc: SectionsDocument) => SectionsDocument;

export function createSectionsSync(deps: SectionsSyncDeps) {
  /** Edits applied locally and not yet confirmed saved. */
  let pending: Edit[] = [];
  let saving: Promise<void> | undefined;

  const replay = (base: SectionsState): SectionsState => ({
    version: base.version,
    doc: pending.reduce((doc, edit) => edit(doc), base.doc),
  });

  async function flush(): Promise<void> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS && pending.length; attempt++) {
      const state = deps.read();
      if (!state) return;
      const sent = pending.length;
      const outcome = await deps.save(state.doc, state.version);
      if (outcome.kind === 'saved') {
        pending = pending.slice(sent);
        const current = deps.read();
        if (current) deps.write({ ...current, version: outcome.version });
        continue;
      }
      if (outcome.kind === 'failed') return;
      const fresh = await deps.load();
      if (!fresh) return;
      deps.write(replay(fresh));
    }
  }

  return {
    /** Apply an edit now; it is saved in the background. */
    update(edit: Edit): void {
      const state = deps.read();
      if (!state) return;
      const doc = edit(state.doc);
      if (doc === state.doc) return;
      pending.push(edit);
      deps.write({ ...state, doc });
      saving ??= flush().finally(() => {
        saving = undefined;
        if (pending.length && deps.read()) {
          saving = flush().finally(() => {
            saving = undefined;
          });
        }
      });
    },
    /** Resolves when everything edited so far has been saved or given up on. */
    async settled(): Promise<void> {
      while (saving) await saving;
    },
    /** Edits the server has not confirmed. */
    unsaved: () => pending.length,
  };
}
