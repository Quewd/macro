import { quewdFileUrl } from '@app/features/quewd-data/api';
import type { CallRecord } from '@service-call/client';
import {
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from 'solid-js';
import {
  type ImportedRecording,
  importedRecordingFileId,
  resolveImportedRecording,
} from '../core/imported-recording';

type FetchUrl = Parameters<typeof resolveImportedRecording>[1];

/** Where playback was when a link had to be renewed. */
export type ResumePoint = { seconds: number; playing: boolean };

/**
 * The playable link of a call copied from quewd.com. Asked for when the call
 * opens, never stored, and renewed once if the file stops loading (links last
 * an hour). Plain signals, not a resource, so a slow link never suspends the
 * call page: only the video area waits. A viewer who may see the call but does
 * not own the file link gets the plain "unavailable" state.
 */
export function createImportedRecording(
  record: () => CallRecord,
  fetchUrl: FetchUrl = quewdFileUrl
) {
  const fileId = createMemo(() => importedRecordingFileId(record()));
  const [state, setState] = createSignal<ImportedRecording | 'loading'>(
    'loading'
  );
  let retried = false;
  let resume: ResumePoint | undefined;
  let generation = 0;

  const load = async (id: string) => {
    const mine = ++generation;
    const result = await resolveImportedRecording(id, fetchUrl);
    if (mine === generation) setState(result);
  };

  // A different call (or file) starts clean: loading, and a fresh renewal.
  createEffect(
    on(fileId, (id) => {
      retried = false;
      resume = undefined;
      setState('loading');
      if (id) void load(id);
    })
  );
  onCleanup(() => {
    generation += 1;
  });

  return {
    /** `undefined` for calls that play by themselves. */
    state: (): ImportedRecording | 'loading' | undefined =>
      fileId() ? state() : undefined,
    /** The file failed to load: renew the link once, remembering where playback was. */
    renewOnce: (at: ResumePoint) => {
      const id = fileId();
      if (!id || retried) return;
      retried = true;
      resume = at;
      void load(id);
    },
    /** The file loaded: allow a later renewal, and hand back the point to resume from. */
    loaded: (): ResumePoint | undefined => {
      retried = false;
      const at = resume;
      resume = undefined;
      return at;
    },
  };
}
