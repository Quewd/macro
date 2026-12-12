/**
 * iQ's mascot, as Eric built it in "QUEWD Mascot Finals" (05 Customize): four
 * characters, four forms, five pieces of gear, ten animals and 39 faces, all
 * drawn from the file's own SVG parts (`iq-mascot-defs.svg`). This module only
 * names those parts; `IQMascot` puts them together exactly as the file does.
 */

/** Q white, Q black, Crew, Phantom: the file's `W`, `K`, `C`, `P`. */
export type MascotCharacter = 'W' | 'K' | 'C' | 'P';
export type MascotForm = 'head' | 'tuck' | 'full' | 'float';
export type MascotGear = 'hoodie' | 'jet' | 'phones' | 'cap' | 'shades';
export type MascotAnimal =
  | 'none'
  | 'cat'
  | 'bear'
  | 'bunny'
  | 'fox'
  | 'pup'
  | 'panda'
  | 'mouse'
  | 'dino'
  | 'koala'
  | 'monkey';

export type Mascot = {
  character: MascotCharacter;
  form: MascotForm;
  /** Index into `FACE_NAMES`: the face iQ wears at rest. */
  face: number;
  gear: MascotGear[];
  animal: MascotAnimal;
};

export const CHARACTERS: readonly [MascotCharacter, string][] = [
  ['W', 'Q white'],
  ['K', 'Q black'],
  ['C', 'Crew'],
  ['P', 'Phantom'],
];

export const FORMS: readonly [MascotForm, string][] = [
  ['head', 'Head'],
  ['tuck', 'Hands + feet'],
  ['full', 'Full body'],
  ['float', 'Floating'],
];

export const GEAR: readonly [MascotGear, string][] = [
  ['hoodie', 'Hoodie'],
  ['jet', 'Jetpack'],
  ['phones', 'Headphones'],
  ['cap', 'Cap'],
  ['shades', 'Shades'],
];

export const ANIMALS: readonly [MascotAnimal, string][] = [
  ['none', 'None'],
  ['cat', 'Cat'],
  ['bear', 'Bear'],
  ['bunny', 'Bunny'],
  ['fox', 'Fox'],
  ['pup', 'Pup'],
  ['panda', 'Panda'],
  ['mouse', 'Mouse'],
  ['dino', 'Dino'],
  ['koala', 'Koala'],
  ['monkey', 'Monkey'],
];

/** The 39 faces, in the file's order: `#em<i>d` / `#em<i>l`. */
export const FACE_NAMES = [
  'Smirk',
  'Smile',
  'Grin',
  'LOL',
  'Wink',
  'Heart eyes',
  'Star struck',
  'Cool',
  'Unimpressed',
  'Side-eye',
  'Eye roll',
  'Shook',
  'Scream',
  'Angry',
  'Rage',
  'Sad',
  'Crying',
  'Sleepy',
  'KO',
  'Thinking',
  'Confused',
  'Nervous',
  'Mind blown',
  'Party',
  'Zany',
  'Tongue out',
  'Kiss',
  'Love',
  'Skeptical',
  'Loading',
  'Glitch',
  'Sus',
  'Evil',
  'Melting',
  'Zipped',
  'Nerd',
  'Angel',
  'Devil',
  'Mic drop',
] as const;

export type FaceName = (typeof FACE_NAMES)[number];

export function faceIndex(name: FaceName): number {
  return FACE_NAMES.indexOf(name);
}

export const DEFAULT_MASCOT: Mascot = {
  character: 'W',
  form: 'head',
  face: 0,
  gear: [],
  animal: 'none',
};

const look = (change: Partial<Mascot>): Mascot => ({
  ...DEFAULT_MASCOT,
  ...change,
});

/** Ready-made looks, just the head, one tap each. */
export const HEAD_LOOKS: readonly Mascot[] = [
  look({ character: 'W' }),
  look({ character: 'K' }),
  look({ character: 'C' }),
  look({ character: 'P' }),
  look({ character: 'K', face: faceIndex('Cool'), gear: ['shades'] }),
  look({ character: 'W', face: faceIndex('Grin'), gear: ['cap'] }),
  look({ character: 'P', face: faceIndex('Wink'), gear: ['phones'] }),
  look({ character: 'C', face: faceIndex('Smile'), animal: 'fox' }),
  look({ character: 'W', face: faceIndex('Star struck'), animal: 'panda' }),
];

/** Ready-made looks with a body, one tap each. */
export const BODY_LOOKS: readonly Mascot[] = [
  look({ form: 'full' }),
  look({ character: 'K', form: 'full', gear: ['hoodie'] }),
  look({ character: 'C', form: 'full', gear: ['cap', 'phones'] }),
  look({ character: 'P', form: 'full', gear: ['jet', 'shades'] }),
  look({ character: 'W', form: 'full', animal: 'bunny' }),
  look({ character: 'K', form: 'float', face: faceIndex('Wink') }),
  look({ character: 'P', form: 'float', gear: ['phones'] }),
  look({ character: 'W', form: 'tuck', face: faceIndex('Grin') }),
  look({ character: 'C', form: 'tuck', gear: ['cap'] }),
  look({ character: 'K', form: 'tuck', animal: 'cat' }),
];

/** Whether two choices draw the same iQ. */
export function sameMascot(a: Mascot, b: Mascot): boolean {
  return (
    a.character === b.character &&
    a.form === b.form &&
    a.face === b.face &&
    a.animal === b.animal &&
    a.gear.length === b.gear.length &&
    a.gear.every((gear) => b.gear.includes(gear))
  );
}

/** A frame around each form, in the file's coordinates, for a tight fit. */
export const FORM_FRAMES: Record<MascotForm, string> = {
  head: '36 72 128 136',
  tuck: '20 70 160 160',
  full: '10 -40 180 280',
  float: '-10 0 220 230',
};

/** Which head family and face material each character uses, as in the file. */
const HEAD_FAMILY: Record<
  MascotCharacter,
  { family: 'q8' | 'q9'; lit: boolean }
> = {
  W: { family: 'q8', lit: false },
  K: { family: 'q8', lit: true },
  C: { family: 'q9', lit: false },
  P: { family: 'q9', lit: true },
};

/** The file's part ids for one choice, wearing face `face`. */
export function mascotRefs(mascot: Mascot, face: number) {
  const c = mascot.character;
  const { family, lit } = HEAD_FAMILY[c];
  const animal = mascot.animal;
  return {
    head: `#${family}head${c}`,
    face: `#em${face}${lit ? 'l' : 'd'}`,
    shoe: `#g14shoe${c}`,
    torso: `#g14torso${c}`,
    hood: `#acc_hood_${c}`,
    hoodieBody: `#acc_hoodie_${c}`,
    animalBack: animal === 'none' ? '#an_none' : `#an_${animal}_b_${c}`,
    animalFront: animal === 'none' ? '#an_none' : `#an_${animal}_f_${c}`,
  };
}

const known = <T extends string>(
  list: readonly [T, string][],
  value: unknown
) => (list.some(([key]) => key === value) ? (value as T) : undefined);

/** A saved choice, kept only where the file can draw it. */
export function parseMascot(raw: unknown): Mascot {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MASCOT, gear: [] };
  const value = raw as Record<string, unknown>;
  const face =
    typeof value.face === 'number' &&
    Number.isInteger(value.face) &&
    value.face >= 0 &&
    value.face < FACE_NAMES.length
      ? value.face
      : DEFAULT_MASCOT.face;
  const saved: unknown[] = Array.isArray(value.gear) ? value.gear : [];
  const gear = GEAR.map(([key]) => key).filter((key) => saved.includes(key));
  return {
    character: known(CHARACTERS, value.character) ?? DEFAULT_MASCOT.character,
    form: known(FORMS, value.form) ?? DEFAULT_MASCOT.form,
    face,
    gear,
    animal: known(ANIMALS, value.animal) ?? DEFAULT_MASCOT.animal,
  };
}

/**
 * What iQ's face does at a line, iQ's own (`iq`) or the person's (`you`):
 * the first rule that matches wins; plain words get no reaction.
 */
const REACTIONS: readonly [RegExp, FaceName, 'iq' | 'you' | 'both'][] = [
  [/\b(wtf|hate|furious|pissed)\b/i, 'Angry', 'both'],
  [/\b(fail(ed|s)?|error|broke(n)?|crash(ed)?)\b/i, 'Shook', 'both'],
  [/\b(sorry|couldn[’']?t|can[’']?t|unable)\b/i, 'Sad', 'both'],
  [/\b(lol|lmao|haha+|hehe)\b|😂|🤣/i, 'LOL', 'both'],
  [/\b(thanks|thank you|thx|love (it|this|you))\b|❤️/i, 'Heart eyes', 'both'],
  [/\brevisions?\b/i, 'Eye roll', 'both'],
  [/\b(overdue|asap|urgent|deadline)\b/i, 'Nervous', 'both'],
  [/\b(done|delivered|shipped|finished|fixed|nailed it)\b/i, 'Party', 'both'],
  [/\b(wow|amazing|awesome|incredible)\b|!!/i, 'Star struck', 'both'],
  [/\?\s*$/, 'Thinking', 'you'],
];

export function reactTo(text: string, who: 'iq' | 'you'): number | undefined {
  const line = text.trim();
  if (!line) return undefined;
  const hit = REACTIONS.find(
    ([pattern, , by]) => (by === 'both' || by === who) && pattern.test(line)
  );
  return hit ? faceIndex(hit[1]) : undefined;
}
