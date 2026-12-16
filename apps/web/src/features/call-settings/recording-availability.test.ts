import type { OwnCallRecordingSettings } from '@service-call/client';
import { describe, expect, it } from 'vitest';
import { recordingUnavailable } from './recording-availability';

const saved = { recordingEnabled: true, requireConsent: false };

describe('recordingUnavailable', () => {
  it('locks the switch when the server says it cannot record', () => {
    expect(recordingUnavailable({ ...saved, recordingAvailable: false })).toBe(
      true
    );
  });

  it('leaves the switch open when the server can record', () => {
    expect(recordingUnavailable({ ...saved, recordingAvailable: true })).toBe(
      false
    );
  });

  it('leaves the switch open when an older server says nothing', () => {
    expect(recordingUnavailable(saved as OwnCallRecordingSettings)).toBe(false);
  });

  it('leaves the switch open while the settings load', () => {
    expect(recordingUnavailable(undefined)).toBe(false);
  });
});
