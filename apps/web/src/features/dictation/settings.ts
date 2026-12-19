import { makePersisted } from '@solid-primitives/storage';
import { createSignal } from 'solid-js';

/**
 * Transcribe on this machine (desktop only). Off by default: turning it on
 * downloads a 135 MB model once. Until that finishes, and whenever it is off,
 * speech is transcribed in the cloud.
 */
export const [onDeviceDictation, setOnDeviceDictation] = makePersisted(
  createSignal(false),
  { name: 'dictationOnDevice' }
);

/** The global hold-to-talk key (desktop). Empty: off. */
export const [holdToTalkKey, setHoldToTalkKey] = makePersisted(
  createSignal(''),
  { name: 'dictationHoldKey' }
);

/** Keys offered in Settings; macOS itself uses some combinations. */
export const HOLD_TO_TALK_KEYS = [
  'Control+Alt+Space',
  'Alt+Shift+Space',
  'Control+Shift+Space',
  'Alt+F5',
] as const;
