import type { IQKind, IQState } from './quewd-iq';

/**
 * iQ's look: one of two characters, then one of that character's four styles.
 * Nothing else is picked.
 */
export type IQCharacter = 'orb' | 'floater';

export type IQLook = { character: IQCharacter; style: IQKind };

export const IQ_CHARACTERS: readonly { id: IQCharacter; label: string }[] = [
  { id: 'orb', label: 'Orb' },
  { id: 'floater', label: 'Floater' },
];

/** Each character's four styles, in the order the picker shows them. */
export const IQ_STYLES: Record<
  IQCharacter,
  readonly { kind: IQKind; label: string }[]
> = {
  orb: [
    { kind: 'core', label: 'Glass core' },
    { kind: 'waves', label: 'Waves' },
    { kind: 'sand', label: 'Sand' },
    { kind: 'liquid', label: 'Liquid' },
  ],
  floater: [
    { kind: 'floater-3d', label: 'Clean 3D' },
    { kind: 'floater-glass', label: 'Glass' },
    { kind: 'floater-flat', label: 'Flat' },
    { kind: 'floater-comic', label: 'Comic' },
  ],
};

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
  if (!raw || typeof raw !== 'object') return DEFAULT_IQ_LOOK;
  const value = raw as Record<string, unknown>;
  const character = IQ_CHARACTERS.find((c) => c.id === value.character)?.id;
  if (!character) return DEFAULT_IQ_LOOK;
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
