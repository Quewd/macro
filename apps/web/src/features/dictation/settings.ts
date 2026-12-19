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

/** The language you speak: "auto" follows the browser, else a BCP-47 tag. */
export const [spokenLanguage, setSpokenLanguage] = makePersisted(
  createSignal('auto'),
  { name: 'dictationLanguage' }
);

/** Names and terms to spell your way, one per line. Saved to the account (vocabulary-sync.ts). */
export const [dictionaryText, setDictionaryText] = makePersisted(
  createSignal(''),
  { name: 'dictationDictionary' }
);

/** Spoken triggers and the text they become: `trigger => text`, one per line. */
export const [snippetsText, setSnippetsText] = makePersisted(createSignal(''), {
  name: 'dictationSnippets',
});

/** Languages offered in Settings; the on-device model reads English only. */
export const SPOKEN_LANGUAGES = [
  ['en-US', 'English'],
  ['es-ES', 'Spanish'],
  ['fr-FR', 'French'],
  ['de-DE', 'German'],
  ['pt-BR', 'Portuguese'],
  ['it-IT', 'Italian'],
  ['nl-NL', 'Dutch'],
  ['ja-JP', 'Japanese'],
  ['ko-KR', 'Korean'],
  ['zh-CN', 'Chinese'],
  ['hi-IN', 'Hindi'],
  ['ar-SA', 'Arabic'],
] as const;

/** Tone for Yap dictation; empty keeps the default fewest-words style. */
export const [voiceTone, setVoiceTone] = makePersisted(createSignal(''), {
  name: 'dictationTone',
});

/** A language name to write dictation in ("Spanish"); empty: no translation. */
export const [translateTo, setTranslateTo] = makePersisted(createSignal(''), {
  name: 'dictationTranslateTo',
});

export const TONES = [
  ['formal', 'Formal'],
  ['casual', 'Casual'],
  ['very_casual', 'Very casual'],
  ['excited', 'Excited'],
] as const;

/**
 * Dictate into other apps (desktop, macOS): with the hold-to-talk key, the
 * words are pasted into the focused field of whatever app is in front. Off
 * until chosen; turning it on raises macOS's Accessibility prompt.
 */
export const [pasteIntoOtherApps, setPasteIntoOtherApps] = makePersisted(
  createSignal(false),
  { name: 'dictationPasteIntoOtherApps' }
);
