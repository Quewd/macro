/**
 * The option catalogue: for every field and option, its label (what the user sees) and its compile
 * phrase (what reaches the prompt), plus the small tables the resolver, compiler and linter share.
 * Labels come from schema.json (via the generated field-defs.ts); phrases are ours.
 */
import { FIELD_DEFS, type FieldDef } from './field-defs';
import {
  PHRASE_OVERRIDES,
  type PhraseOverride,
  TEMPLATE_OVERRIDES,
} from './phrases';
import { asText, sanitize } from './text';
import type {
  DoNotInheritElement,
  FieldId,
  FieldValue,
  ReferenceRole,
} from './types';

export interface OptionEntry {
  label: string;
  /** The words that reach the prompt for this option. Never empty. */
  phrase: string;
  /** True when the phrase is the whole clause and the field's wording template is not applied. */
  full: boolean;
  /** True when COMPILE-RULES section 2 derived the phrase (no explicit entry). */
  derived: boolean;
}

export interface CatalogField extends FieldDef {
  optionEntries: readonly OptionEntry[];
}

/** First words that keep their capital in a derived phrase (proper nouns, brands, languages). */
const PROPER_FIRST_WORDS: ReadonlySet<string> = new Set([
  'Sony',
  'Kodak',
  'Cooke',
  'Zeiss',
  'Leica',
  'Rembrandt',
  'Canon',
  'Fuji',
  'Panavision',
  'Blackmagic',
  'Phantom',
  'Helios',
  'Lomo',
  'Ilford',
  'CineStill',
  'Polaroid',
  'Hollywood',
  'Steadicam',
  'English',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Italian',
  'Japanese',
  'Korean',
  'Chinese',
  'Hindi',
  'Arabic',
  'American',
  'British',
  'Australian',
  'Irish',
  'Indian',
  'Southern',
  'New',
  'Latin',
  'Castilian',
  'Eleven',
  'Multilingual',
  'Flash',
  'My',
  'Brand',
]);

/** COMPILE-RULES section 2: parentheses removed, commas turned to spaces, first letter lowercased. */
export function derivePhrase(label: string): string {
  let text = label.replace(/\s*\([^)]*\)/g, '');
  text = text.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  const firstWord = text.split(' ')[0] ?? '';
  const bareFirst = firstWord.replace(/-.*$/, '');
  const lowerable =
    /^[A-Z][a-z]*$/.test(bareFirst) && !PROPER_FIRST_WORDS.has(bareFirst);
  if (lowerable) text = text.charAt(0).toLowerCase() + text.slice(1);
  return text;
}

function entryFor(fieldId: FieldId, label: string): OptionEntry {
  const override: PhraseOverride | undefined =
    PHRASE_OVERRIDES[fieldId]?.[label];
  if (override === undefined)
    return { label, phrase: derivePhrase(label), full: false, derived: true };
  if (typeof override === 'string')
    return { label, phrase: override, full: false, derived: false };
  return { label, phrase: override.full, full: true, derived: false };
}

export const CATALOG: readonly CatalogField[] = FIELD_DEFS.map((def) => ({
  ...def,
  optionEntries: def.options.map((label) => entryFor(def.id, label)),
}));

const CATALOG_INDEX: ReadonlyMap<FieldId, CatalogField> = new Map(
  CATALOG.map((field): [FieldId, CatalogField] => [field.id, field])
);
const ORDER_INDEX: ReadonlyMap<FieldId, number> = new Map(
  CATALOG.map((field, index): [FieldId, number] => [field.id, index])
);

export function getField(id: FieldId): CatalogField {
  const field = CATALOG_INDEX.get(id);
  if (!field) throw new Error(`Unknown prompt sheet field: ${id}`);
  return field;
}

export function isFieldId(id: string): id is FieldId {
  return CATALOG_INDEX.has(id as FieldId);
}

export function fieldOrder(id: FieldId): number {
  return ORDER_INDEX.get(id) ?? Number.MAX_SAFE_INTEGER;
}

export function findOption(
  id: FieldId,
  label: string
): OptionEntry | undefined {
  return getField(id).optionEntries.find((entry) => entry.label === label);
}

/** The compile phrase for an option label; a value that is not a known label is returned as free text. */
export function phraseFor(id: FieldId, label: string): string {
  return findOption(id, label)?.phrase ?? sanitize(label);
}

/** Wording template for a field, with `{v}` for an option phrase and `{t}` for free text. */
export function templateFor(id: FieldId): string | undefined {
  return TEMPLATE_OVERRIDES[id] ?? getField(id).wording;
}

/** Renders one field value to words (the catalogue phrase inside the field's wording template). */
export function renderField(id: FieldId, value: FieldValue): string {
  const field = getField(id);
  const template = templateFor(id);
  if (field.kind === 'boolean')
    return value === true && template ? template : '';
  if (field.kind === 'beats') return '';
  if (field.kind === 'number') {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return '';
    return template ? template.replace('{v}', String(n)) : String(n);
  }
  if (field.kind === 'text') {
    const text = sanitize(asText(value));
    if (text.length === 0) return '';
    return template?.includes('{t}') ? template.replace('{t}', text) : text;
  }
  const labels = Array.isArray(value)
    ? (value as string[]).map((item) => asText(item))
    : [asText(value)];
  const entries = labels.map(
    (label) =>
      findOption(id, label) ?? {
        label,
        phrase: sanitize(label),
        full: false,
        derived: false,
      }
  );
  if (entries.length === 1 && entries[0]?.full) return entries[0].phrase;
  const joined = entries.map((entry) => entry.phrase).join(', ');
  if (!template || !template.includes('{v}')) return joined;
  return template.replace('{v}', joined);
}

/** Option labels that mean "nothing chosen"; the resolver drops them (COMPILE-RULES pipeline step 1). */
const NEUTRAL_LABELS: ReadonlySet<string> = new Set([
  'Not specified',
  'None',
  'None (no glasses)',
  'As in the reference',
  'As in the voice reference',
  'Auto',
  'No',
  'Nothing is locked',
  'Standalone',
  'Real time',
  'Make a new place',
  'Keep the place from the reference',
  'Model voice',
  'Neutral',
  'Stays the same',
  '0 (normal)',
  'Natural (as generated)',
  'Scene',
]);

/** Fields where "Neutral" or similar is a real answer, not "nothing chosen". */
const NEUTRAL_EXCEPTIONS: ReadonlySet<FieldId> = new Set([
  'au_accent',
  'au_gender',
  'act_arc_from',
  'act_expr',
]);

export function isNeutralLabel(id: FieldId, label: string): boolean {
  if (NEUTRAL_EXCEPTIONS.has(id))
    return (
      label === 'Not specified' ||
      label === 'None' ||
      label === 'As in the reference'
    );
  return NEUTRAL_LABELS.has(label);
}

/** Fields that live in the sheet for the record but never compile to words (decorative numbers, parameters). */
export const NO_COMPILE_FIELDS: ReadonlySet<FieldId> = new Set<FieldId>([
  'cam_fps',
  'cam_iso',
  'lt_kelvin_num',
  'lt_lux',
  'lt_lumens',
  'tm_fps',
  'tm_duration',
  'tm_handle',
  'tm_ends',
  'out_aspect',
  'out_res',
  'out_bitrate',
  'out_seed',
  'out_draft',
  'out_count',
  'out_text',
  'au_voice_src',
  'subj_variant',
  'subj_source',
  'subj_kind',
  'cam_preset',
  'ct_mode',
  'env_lock',
  'br_kit',
  'sf_consent',
  'sf_ip',
  'intent',
]);

/** Terms that must never appear in a compiled phrase (COMPILE-RULES L-J01). */
export const BANNED_TOKENS: readonly RegExp[] = [
  /\bmasterpiece\b/i,
  /\b8k\b/i,
  /\bultra[- ]detailed\b/i,
];

/** COMPILE-RULES section 1 step 5: dropped in this order until the prompt fits the budget. */
export const BUDGET_DROP_ORDER: readonly FieldId[] = [
  'cam_shutter',
  'cam_format',
  'lt_ratio',
  'lt_level',
  'lt_stops',
  'cam_pol',
  'lt_shadows',
];

/** Terse families keep at most three cues, highest priority first (order of `compose-prompt.ts`). */
export const TERSE_CUE_PRIORITY = [
  'lighting',
  'grade',
  'lens',
  'focal',
  'aperture',
  'genre',
  'movement',
  'camera',
] as const;
export type TerseCue = (typeof TERSE_CUE_PRIORITY)[number];

export const TERSE_CUE_FIELDS: Readonly<Record<TerseCue, readonly FieldId[]>> =
  {
    lighting: ['lt_style', 'lt_time', 'lt_source', 'lt_dir'],
    grade: ['col_lut'],
    lens: ['cam_lens'],
    focal: ['cam_focal'],
    aperture: ['cam_aperture'],
    genre: ['st_genre'],
    movement: ['cam_move'],
    camera: ['cam_body'],
  };

/** Weight of a field for terse families: lower number wins. 0 means no explicit priority. */
export function fieldPriority(id: FieldId): number {
  for (const [index, cue] of TERSE_CUE_PRIORITY.entries()) {
    if (TERSE_CUE_FIELDS[cue].includes(id)) return index + 1;
  }
  return 0;
}

export interface MoveInfo {
  /** Lower-case name used in prose and Kling. */
  plain: string;
  /** Upper-case name used by Seedance (the one capitalised camera move). */
  caps: string;
  /** True when the move already implies its direction (push-in, zoom...). */
  impliesDirection: boolean;
  /** True when a move without a direction is vague (lint L-C05). */
  needsDirection: boolean;
  /** True for moves that reveal something (lint L-C06). */
  reveal: boolean;
}

const MOVE_FLAGS: Readonly<
  Record<string, { implies?: boolean; needs?: boolean; reveal?: boolean }>
> = {
  'Push-in (dolly in)': { implies: true },
  'Pull-back (dolly out)': { implies: true },
  'Zoom in': { implies: true },
  'Zoom out': { implies: true },
  'Crash zoom': { implies: true },
  'Dolly zoom (vertigo)': { implies: true },
  'Rack focus': { implies: true },
  'Macro pull-back reveal': { implies: true, reveal: true },
  'Backpedal ahead of subject': { implies: true },
  'Follow / tracking': { implies: true },
  Handheld: { implies: true },
  'Slow drift': { implies: true },
  'Gimbal glide': { implies: true },
  'Steadicam glide': { implies: true },
  'Helicopter shot': { implies: true },
  'Robot arm': { implies: true },
  'Dolly left or right (truck)': { needs: true },
  Pan: { needs: true },
  Tilt: { needs: true },
  'Pedestal (rise or lower)': { needs: true },
  'Crane / jib': { needs: true },
  'Orbit / arc around subject': { needs: true },
  'Whip pan': { needs: true },
  'Whip tilt': { needs: true },
  'Parallax reveal (sideways slide)': { needs: true, reveal: true },
  'Roll (camera rotation)': { needs: true },
  'FPV swoop': { needs: true },
  'Aerial / drone fly-over': { needs: true },
  'Reveal from behind an object': { needs: true, reveal: true },
  'Through-shot (camera passes through a gap)': { implies: true },
  'Bullet time (frozen action, camera arcs)': { implies: true },
  'Snorricam (camera locked to the subject)': { implies: true },
  'POV / first person': { implies: true },
};

/** Info for a camera move label, or undefined for "Static, locked-off" and unknown labels. */
export function moveInfo(label: string): MoveInfo | undefined {
  if (label === 'Static, locked-off') return undefined;
  const entry = findOption('cam_move', label);
  if (!entry) return undefined;
  const flags = MOVE_FLAGS[label] ?? {};
  return {
    plain: entry.phrase,
    caps: entry.phrase.toUpperCase(),
    impliesDirection: flags.implies === true,
    needsDirection: flags.needs === true,
    reveal: flags.reveal === true,
  };
}

export const STATIC_MOVE_LABEL = 'Static, locked-off';

/** Moves that are a lens change: the perspective stays frozen (CR-D-06). */
export const ZOOM_MOVES: readonly string[] = [
  'Zoom in',
  'Zoom out',
  'Crash zoom',
];
/** Moves where the camera itself travels (CR-D-06). */
export const DOLLY_MOVES: readonly string[] = [
  'Push-in (dolly in)',
  'Pull-back (dolly out)',
  'Dolly left or right (truck)',
];
export const ZOOM_CLAUSE = 'a lens change, the camera does not move';
export const DOLLY_CLAUSE = 'the camera itself moves';

/**
 * Rare terms always carry their visible result (CR-D-03, OFF: a niche term plus what it does). Wording is ours.
 */
export const RARE_MOVE_RESULT: Readonly<Record<string, string>> = {
  'Rack focus': 'focus shifting from the foreground to the subject',
  'Dolly zoom (vertigo)':
    'the subject holds the same size while the background compresses',
  'Whip pan': 'a motion-blurred sweep',
  'Whip tilt': 'a motion-blurred vertical sweep',
  'FPV swoop': 'banking along its path with motion blur',
  'Bullet time (frozen action, camera arcs)':
    'the action frozen mid-motion while the camera arcs around it',
  'Follow / tracking':
    "matching the subject's speed with the background blurring opposite to the motion",
  'Snorricam (camera locked to the subject)':
    'the subject stays fixed in frame while the background swings',
  'Through-shot (camera passes through a gap)':
    'passing through the gap without cutting',
};

/** What a move relates to its target with: `slow ORBIT clockwise around the presenter`. */
export const MOVE_TARGET_PREPOSITION: Readonly<Record<string, string>> = {
  'Push-in (dolly in)': 'toward',
  'Pull-back (dolly out)': 'away from',
  'Orbit / arc around subject': 'around',
  'Follow / tracking': 'following',
  'Backpedal ahead of subject': 'ahead of',
  'Zoom in': 'toward',
  'Zoom out': 'away from',
  'Crash zoom': 'into',
  'Dolly zoom (vertigo)': 'on',
  'Snorricam (camera locked to the subject)': 'locked to',
};

export const ORBIT_LABEL = 'Orbit / arc around subject';
export const CLOSE_SHOT_SIZES: readonly string[] = [
  'Close-up',
  'Extreme close-up',
  'Insert / detail',
  'Macro',
];
/** Orbit sweep (degrees) above which a close subject collapses (CR-D-07). */
export const CLOSE_ORBIT_MAX_DEG = 60;

/** Order of shot sizes from widest to tightest, for cross-shot checks (lint DL-40). */
export function sizeRank(text: string): number | undefined {
  const t = text.toLowerCase();
  if (/extreme wide|extreme long/.test(t)) return 0;
  if (/extreme close|insert|macro|detail/.test(t)) return 7;
  if (/medium close/.test(t)) return 5;
  if (/close/.test(t)) return 6;
  if (/cowboy|medium full|medium-full/.test(t)) return 3;
  if (/full/.test(t)) return 2;
  if (/medium/.test(t)) return 4;
  if (/wide|establishing/.test(t)) return 1;
  return undefined;
}

/** Quality tokens the research says to avoid (lint DL-103, warn only: no source measured an effect). */
export const BANNED_QUALITY_EXTENDED: readonly RegExp[] = [
  /\bhighly detailed\b/i,
  /\bultra[- ]realistic\b/i,
  /\bphotorealistic\b/i,
  /\baward[- ]winning\b/i,
  /\bbreathtaking\b/i,
  /\bstunning\b/i,
  /\bincredible detail\b/i,
  /\b4k\b/i,
];

/** Reference elements a role takes by default, and what it refuses by default (spec section 3). */
export const ROLE_DEFAULT_INHERIT: Readonly<
  Record<ReferenceRole, readonly string[]>
> = {
  identity: ['face', 'hair', 'age_build'],
  wardrobe: ['wardrobe'],
  product: ['props'],
  scene: ['place', 'layout', 'lighting', 'lens_feel'],
  style: ['colour_grade'],
  first_frame: ['framing'],
  last_frame: ['framing'],
  composition: ['framing'],
  camera_motion: ['camera_path'],
  performance: ['gestures', 'expression', 'mouth_timing'],
  pacing: ['motion'],
  edit_master: [],
  continuation: ['motion', 'lighting'],
  voice: ['voice_timbre', 'accent'],
  dialogue_timing: ['words', 'mouth_timing'],
  music: ['music'],
  ambience: ['ambience'],
  storyboard: ['framing'],
  clay_blockout: ['place', 'camera_path'],
};

export const ROLE_DEFAULT_DO_NOT: Readonly<
  Record<ReferenceRole, readonly DoNotInheritElement[]>
> = {
  identity: ['place', 'motion', 'lighting', 'framing'],
  wardrobe: ['face', 'place'],
  product: ['place'],
  scene: ['people', 'text'],
  style: ['people', 'layout'],
  first_frame: [],
  last_frame: [],
  composition: ['face', 'wardrobe'],
  camera_motion: ['people', 'wardrobe', 'place', 'colour_grade'],
  performance: ['face', 'wardrobe'],
  pacing: [],
  edit_master: [],
  continuation: [],
  voice: ['words'],
  dialogue_timing: [],
  music: ['words'],
  ambience: ['words'],
  storyboard: ['layout', 'text', 'people'],
  clay_blockout: ['colour_grade', 'face'],
};

/** Roles that need an exclusion list (lint L-R02). */
export const ROLES_NEEDING_EXCLUSIONS: ReadonlySet<ReferenceRole> =
  new Set<ReferenceRole>([
    'identity',
    'wardrobe',
    'product',
    'scene',
    'style',
    'composition',
    'camera_motion',
    'performance',
  ]);

/** Which sheet fields a reference element covers (one element, one source). */
export const ELEMENT_FIELDS: Readonly<Record<string, readonly FieldId[]>> = {
  face: ['subj_desc', 'subj_skin', 'subj_makeup'],
  hair: ['subj_hair', 'subj_facial'],
  age_build: ['subj_age'],
  wardrobe: [
    'subj_top',
    'subj_sleeve',
    'subj_outer',
    'subj_head',
    'subj_eyewear',
    'subj_jewel',
  ],
  place: [
    'env_type',
    'env_desc',
    'env_dress',
    'env_busy',
    'env_screens',
    'env_atmos',
    'env_people',
    'env_era',
  ],
  lighting: [
    'lt_time',
    'lt_weather',
    'lt_source',
    'lt_style',
    'lt_dir',
    'lt_height',
    'lt_quality',
    'lt_diffuse',
    'lt_fill',
    'lt_back',
    'lt_ratio',
    'lt_kelvin',
    'lt_tint',
    'lt_level',
    'lt_stops',
    'lt_highlights',
    'lt_shadows',
    'lt_practicals',
  ],
  colour_grade: [
    'col_lut',
    'col_lut_strength',
    'col_palette',
    'col_sat',
    'col_contrast',
  ],
};

/** The move fields a "match the reference camera" switch hides (the compiler reads them, not the resolver). */
export const MOVE_FIELDS: readonly FieldId[] = [
  'cam_move',
  'cam_dir',
  'cam_speed',
  'cam_ease',
  'cam_amount',
  'cam_arc_deg',
  'cam_start',
  'cam_end',
  'cam_cause',
  'cam_motive',
];

/** Words that read like a celebrity, franchise or brand name (lint L-S04). Small on purpose; the server list can be larger. */
export const BLOCKED_NAMES: readonly string[] = [
  'marvel',
  'disney',
  'pixar',
  'star wars',
  'harry potter',
  'batman',
  'superman',
  'spider-man',
  'spiderman',
  'iron man',
  'pokemon',
  'mickey mouse',
  'mario',
  'minecraft',
  'fortnite',
  'barbie',
  'hello kitty',
  'taylor swift',
  'beyonce',
  'elon musk',
  'kim kardashian',
  'tom cruise',
  'brad pitt',
  'keanu reeves',
  'will smith',
  'dwayne johnson',
  'mr beast',
  'mrbeast',
  'nike',
  'coca-cola',
  'coca cola',
  'apple logo',
  'mcdonald',
];
