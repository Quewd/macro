import type { CallRecord } from '@service-call/client';

/**
 * Calls copied from quewd.com have no recording file of their own. The call
 * names the quewd.com file instead, and the app asks for a short-lived signed
 * link when the call opens. Only the person whose own file link it is gets one.
 */
type ImportedRecordingRecord = Pick<
  CallRecord,
  'recordingUrl' | 'recordingParts' | 'source'
>;

export type ImportedRecording =
  | { status: 'ready'; url: string }
  | { status: 'unavailable' };

/** The quewd.com file to play, or `undefined` when the call plays by itself or has none. */
export function importedRecordingFileId(
  record: ImportedRecordingRecord
): string | undefined {
  // Only a call copied from quewd.com has a source file id; the server leaves it off every other call.
  if (record.recordingUrl) return undefined;
  if ((record.recordingParts ?? []).length > 0) return undefined;
  return record.source?.fileId ?? undefined;
}

type SignedUrl = {
  isOk(): boolean;
  value?: { url: string };
};

/**
 * Asks for a fresh signed link. Any refusal (the viewer does not own the file
 * link, the file is gone, the network fails) is the plain "unavailable" state,
 * never an error. The link is returned, not stored.
 */
export async function resolveImportedRecording(
  fileId: string,
  fetchUrl: (fileId: string) => Promise<SignedUrl>
): Promise<ImportedRecording> {
  try {
    const result = await fetchUrl(fileId);
    const url = result.isOk() ? result.value?.url : undefined;
    return url ? { status: 'ready', url } : { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}
