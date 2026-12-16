import type { OwnCallRecordingSettings } from '@service-call/client';

/**
 * Whether the server said it cannot record. An older server sends no
 * `recordingAvailable`, which must not lock the switch.
 */
export function recordingUnavailable(
  settings: OwnCallRecordingSettings | undefined
): boolean {
  return settings?.recordingAvailable === false;
}
