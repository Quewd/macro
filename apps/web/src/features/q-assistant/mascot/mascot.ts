/**
 * iQ's mascot, as Eric built it in "QUEWD Mascot Finals" (05 Customize): four
 * characters, four forms, five pieces of gear, ten animals and 47 faces, all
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

/** How many faces are emoji, drawn as `#em<i>d` / `#em<i>l`. */
const EMOJI_FACES = 39;

/**
 * Every face, in the file's order: the 39 emoji, then the crew's eight own
 * faces. Saved looks keep a face's index, so new ones go at the end.
 */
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
  'Idle',
  'Reviewing',
  'Shocked',
  'Excuse me?',
  'Nailed it',
  'Done with you',
  'Crew smirk',
  'Phantom grin',
] as const;

export type FaceName = (typeof FACE_NAMES)[number];

export function faceIndex(name: FaceName): number {
  return FACE_NAMES.indexOf(name);
}

/** The crew's own faces, by the file's part ids: dark material, then lit. */
const CREW_FACES: readonly [string, string][] = [
  ['#q8fw0', '#q8fk0'],
  ['#q8fw1', '#q8fk1'],
  ['#q8fw2', '#q8fk2'],
  ['#q8fw3', '#q8fk3'],
  ['#q8fw4', '#q8fk4'],
  ['#q8fw5', '#q8fk5'],
  ['#q10cD', '#q10cL'],
  ['#q10pD', '#q10pL'],
];

/** Every face as the picker lists them: the crew's own first. */
export const FACE_ORDER: readonly number[] = [
  ...CREW_FACES.map((_, index) => EMOJI_FACES + index),
  ...FACE_NAMES.slice(0, EMOJI_FACES).map((_, index) => index),
];

/** The face each character comes with. */
const OWN_FACE: Record<MascotCharacter, number> = {
  W: faceIndex('Smirk'),
  K: faceIndex('Smirk'),
  C: faceIndex('Crew smirk'),
  P: faceIndex('Phantom grin'),
};

/**
 * Switch character: one still on the face it came with gets the new
 * character's; a face the person picked stays.
 */
export function asCharacter(
  mascot: Mascot,
  character: MascotCharacter
): Mascot {
  const untouched = mascot.face === OWN_FACE[mascot.character];
  return {
    ...mascot,
    character,
    face: untouched ? OWN_FACE[character] : mascot.face,
  };
}

export const DEFAULT_MASCOT: Mascot = {
  character: 'W',
  form: 'head',
  face: 0,
  gear: [],
  animal: 'none',
};

/** A head with room for whatever it wears: ears, cap, headphones, jets. */
export const WORN_HEAD_FRAME = '20 34 160 180';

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
    face:
      CREW_FACES[face - EMOJI_FACES]?.[lit ? 1 : 0] ??
      `#em${face}${lit ? 'l' : 'd'}`,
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
