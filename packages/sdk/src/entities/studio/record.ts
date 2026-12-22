/**
 * An image that was made and charged for, but whose Studio History row the
 * server could not write, comes back with a record. Sending it back writes
 * the row without a new charge.
 */
import type {
  PendingHistoryRecord,
  StudioErrorBody,
  StudioGeneration as StudioGenerationBody,
} from '../../../generated/cognition/types.gen';
import { unwrap } from '../../utils';
import type { QuewdClient } from '../../utils/client';

/** @internal The record of an image made but not written to History. */
export function notRecorded(error: unknown): PendingHistoryRecord | undefined {
  if (typeof error !== 'object' || error === null) return;
  const body = error as StudioErrorBody;
  return body.code === 'history_unavailable' && body.record
    ? body.record
    : undefined;
}

/**
 * @internal Write the History row of an image that was made but not recorded.
 * Idempotent on the row id; a copy already in Assets is linked, not repeated.
 */
export async function recordHistory(
  client: QuewdClient,
  pending: PendingHistoryRecord,
): Promise<StudioGenerationBody> {
  return unwrap(await client.cognition.studioRecord({ body: pending }));
}
