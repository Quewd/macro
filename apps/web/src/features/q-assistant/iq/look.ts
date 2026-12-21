import type { IQKind, IQState } from './quewd-iq';

/**
 * iQ's look: one of two characters, then one of that character's four styles.
 * Nothing else is picked.
 */
export type IQCharacter = 'orb' | 'floater';

export type IQLook = { character: IQCharacter; style: IQKind };

export const IQ_CHARACTERS = [
  { id: 'orb', name: 'qAssistant.lookOrb' },
  { id: 'floater', name: 'qAssistant.lookFloater' },
] as const satisfies readonly { id: IQCharacter; name: string }[];

/** Each character's four styles, in the order the picker shows them. */
export const IQ_STYLES = {
  orb: [
    { kind: 'core', name: 'qAssistant.lookCore' },
    { kind: 'waves', name: 'qAssistant.lookWaves' },
    { kind: 'sand', name: 'qAssistant.lookSand' },
    { kind: 'liquid', name: 'qAssistant.lookLiquid' },
  ],
  floater: [
    { kind: 'floater-3d', name: 'qAssistant.lookFloater3d' },
    { kind: 'floater-glass', name: 'qAssistant.lookFloaterGlass' },
    { kind: 'floater-flat', name: 'qAssistant.lookFloaterFlat' },
    { kind: 'floater-comic', name: 'qAssistant.lookFloaterComic' },
  ],
} as const satisfies Record<
  IQCharacter,
  readonly { kind: IQKind; name: string }[]
>;

/** A new person's iQ: the glass core orb. */
export const DEFAULT_IQ_LOOK: IQLook = { character: 'orb', style: 'core' };

const stylesOf = (character: IQCharacter) => IQ_STYLES[character];

/** Switch character: the new one starts on its first style. */
export function withCharacter(look: IQLook, character: IQCharacter): IQLook {
  if (look.character === character) return look;
  return { character, style: stylesOf(character)[0].kind };
}

/** Pick a style of the current character; another character's is ignored. */
export function withStyle(look: IQLook, style: IQKind): IQLook {
  if (!stylesOf(look.character).some((s) => s.kind === style)) return look;
  return { ...look, style };
}

/**
 * A saved look, read defensively: anything else (including the old mascot's
 * character/form/face/gear/animal) is the default.
 */
export function parseIQLook(raw: unknown): IQLook {
  return readIQLook(raw) ?? DEFAULT_IQ_LOOK;
}

/** A saved look, or undefined when it names no character of this iQ. */
export function readIQLook(raw: unknown): IQLook | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  const character = IQ_CHARACTERS.find((c) => c.id === value.character)?.id;
  if (!character) return undefined;
  const style = stylesOf(character).find((s) => s.kind === value.style)?.kind;
  return { character, style: style ?? stylesOf(character)[0].kind };
}

/**
 * What iQ is doing, for its drawing: the person speaking comes first, then iQ
 * speaking aloud, then iQ writing a reply; otherwise it idles.
 */
export function iqActivity(input: {
  listening: boolean;
  speaking: boolean;
  writing: boolean;
}): IQState {
  if (input.listening) return 'listen';
  if (input.speaking) return 'talk';
  if (input.writing) return 'type';
  return 'idle';
}
