import { makePersisted } from '@solid-primitives/storage';
import { createSignal } from 'solid-js';

/**
 * What happens to spoken words before they land in the composer:
 * - plain: the raw transcript.
 * - yap: the shortest version that keeps every fact, name and decision.
 * - assist: a structured iQ prompt (goal, constraints, context, skills).
 */
export type VoiceMode = 'plain' | 'yap' | 'assist';

export const VOICE_MODES: readonly VoiceMode[] = ['plain', 'yap', 'assist'];

export const [voiceMode, setVoiceMode] = makePersisted(
  createSignal<VoiceMode>('plain'),
  { name: 'voiceInputMode' }
);

/** Assist sends the structured prompt to iQ itself. Off: it fills the box. */
export const [assistAutoSend, setAssistAutoSend] = makePersisted(
  createSignal(false),
  { name: 'voiceAssistAutoSend' }
);

/** The next mode in the cycle, skipping Assist where it makes no sense. */
export function nextVoiceMode(
  current: VoiceMode,
  allowAssist: boolean
): VoiceMode {
  const modes = VOICE_MODES.filter((m) => allowAssist || m !== 'assist');
  const at = modes.indexOf(current);
  return modes[(at + 1) % modes.length] ?? 'plain';
}
