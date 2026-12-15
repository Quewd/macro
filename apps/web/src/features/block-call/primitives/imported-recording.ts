import { quewdFileUrl } from '@app/features/quewd-data/api';
import type { CallRecord } from '@service-call/client';
import { createMemo, createResource } from 'solid-js';
import {
  type ImportedRecording,
  importedRecordingFileId,
  resolveImportedRecording,
} from '../core/imported-recording';

/**
 * The playable link of a call copied from quewd.com. Asked for when the call
 * opens, never stored, and asked for once more if the file stops loading
 * (an expired link). A viewer who may see the call but does not own the file
 * link gets the plain "unavailable" state.
 */
export function createImportedRecording(record: () => CallRecord) {
  const fileId = createMemo(() => importedRecordingFileId(record()));
  const [resource, { refetch }] = createResource(fileId, (id) =>
    resolveImportedRecording(id, quewdFileUrl)
  );
  let retried = false;
  return {
    /** `undefined` for calls that play by themselves or while the link loads. */
    state: (): ImportedRecording | undefined =>
      fileId() ? resource() : undefined,
    loading: () => !!fileId() && resource.loading,
    refreshOnce: () => {
      if (retried || !fileId()) return;
      retried = true;
      void refetch();
    },
  };
}
