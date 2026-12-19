import type { VoiceMode } from '@app/features/yap/mode';
import { makePersisted } from '@solid-primitives/storage';
import { createSignal } from 'solid-js';

/**
 * What you dictated, kept on this device only, text only (never audio), so a
 * lost draft can be copied back. Off by default; turning it off erases it.
 */
export interface DictationEntry {
  id: string;
  at: number;
  text: string;
  mode: VoiceMode;
}

export const MAX_HISTORY = 50;

const [on, setOn] = makePersisted(createSignal(false), {
  name: 'dictationHistoryOn',
});
const [entries, setEntries] = makePersisted(
  createSignal<DictationEntry[]>([]),
  {
    name: 'dictationHistory',
  }
);

export const dictationHistoryOn = on;
export const dictationHistory = entries;

export function setDictationHistoryOn(value: boolean) {
  setOn(value);
  if (!value) setEntries([]);
}

export function recordDictation(text: string, mode: VoiceMode) {
  if (!on() || !text.trim()) return;
  const entry: DictationEntry = {
    id: crypto.randomUUID(),
    at: Date.now(),
    text: text.trim(),
    mode,
  };
  setEntries([entry, ...entries()].slice(0, MAX_HISTORY));
}

export const removeDictation = (id: string) =>
  setEntries(entries().filter((entry) => entry.id !== id));

export const clearDictationHistory = () => setEntries([]);
