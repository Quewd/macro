import type { VoiceMode } from '@app/features/yap/mode';

/** How many recordings in a mode name the mode in words before only its icon. */
export const MODE_HINT_USES = 3;

export function modeHintKey(mode: VoiceMode): string {
  return `quewd:voice-mode-hint:${mode}`;
}

/** Recordings already started in a mode; anything unreadable counts as none. */
export function parseModeHintUses(raw: string | null): number {
  const uses = Number(raw);
  return Number.isInteger(uses) && uses > 0 ? uses : 0;
}

export function showModeHint(uses: number): boolean {
  return uses < MODE_HINT_USES;
}
