/**
 * resolve(sheet): turns what the user typed into the values the compiler may use (COMPILE-RULES
 * pipeline step 1). It drops empty and "nothing chosen" values, expands a camera preset, drops fields
 * a reference already supplies (one element, one source) and fields the tool cannot take, applies the
 * conflict rules from the Cinema stills composer, and fills the few structural defaults.
 * Pure and deterministic.
 */
import {
  CATALOG,
  ELEMENT_FIELDS,
  findOption,
  getField,
  isFieldId,
  isNeutralLabel,
  ROLE_DEFAULT_INHERIT,
} from './catalog';
import type { ToolKey } from './field-defs';
import { type RouteCapabilities, routeFor } from './routes';
import { asText } from './text';
import type {
  FieldId,
  FieldValue,
  ModelFamily,
  PromptSheet,
  PromptTool,
  Reference,
  SheetIntent,
} from './types';

export type FieldMap = Partial<Record<FieldId, FieldValue>>;

export interface ResolveNote {
  id: string;
  severity: 'info' | 'warn';
  message: string;
  field?: FieldId;
  /** Lint rule this note shares its check with, when there is one. */
  ruleId?: string;
}

export interface ResolvedParams {
  aspect: string;
  resolution: string;
  durationSeconds: number;
  bitrate: string;
  seed?: number;
  draft: boolean;
  soundOn: boolean;
}

export interface ResolvedReference extends Reference {
  /** The token as written in a prompt: `@Image1`. */
  tag: string;
}

export interface ResolvedSheet {
  intent: SheetIntent;
  tool: PromptTool | undefined;
  family: ModelFamily;
  /** True for the edit recipes (edit, reperform, camera_only, put_in_shot on the edit tool). */
  edit: boolean;
  /** Effective values: empty, "nothing chosen", unsupported and reference-supplied fields removed. */
  fields: FieldMap;
  /** Every value the user set, untouched. Lint reads this. */
  raw: FieldMap;
  references: ResolvedReference[];
  params: ResolvedParams;
  notes: ResolveNote[];
  /** The route this sheet runs on (what it can take, which camera moves are platform built-ins). */
  route: RouteCapabilities;
}

const STAGES = ['shot', 'rig', 'post', 'out'] as const;

/** Every field value present in the sheet, flattened by field id. */
export function flattenSheet(sheet: PromptSheet): FieldMap {
  const out: FieldMap = {};
  for (const stage of STAGES) {
    const groups = sheet[stage] as unknown as
      | Record<string, Record<string, unknown> | undefined>
      | undefined;
    if (!groups) continue;
    for (const group of Object.keys(groups).sort()) {
      const values = groups[group];
      if (!values) continue;
      for (const id of Object.keys(values)) {
        if (!isFieldId(id)) continue;
        const value = values[id];
        if (value === undefined || value === null) continue;
        out[id] = value as FieldValue;
      }
    }
  }
  return out;
}

const TOOL_KEY: Readonly<Record<PromptTool, ToolKey>> = {
  video: 'VC',
  'edit-video': 'EV',
  dejavu: 'DJ',
  shorts: 'SH',
  tonality: 'TN',
  image: 'IM',
  marketing: 'MA',
  ads: 'MA',
  audio: 'AU',
  'cinema-studio': 'VC',
};

function toolKeyOf(tool: PromptTool | undefined, family: ModelFamily): ToolKey {
  if (tool) return TOOL_KEY[tool];
  if (family.startsWith('image-')) return 'IM';
  if (family === 'speech') return 'AU';
  return 'VC';
}

export function familyOf(sheet: PromptSheet): ModelFamily {
  if (sheet.family) return sheet.family;
  const model = sheet.model ?? '';
  if (/kling/.test(model)) return 'kling';
  if (/dop/.test(model)) return 'dop';
  if (/gpt-image/.test(model)) return 'image-gpt';
  if (/nano-banana|gemini/.test(model)) return 'image-gemini';
  if (/soul/.test(model)) return 'image-soul';
  if (/flux|z-image/.test(model)) return 'image-flux';
  if (/voice|eleven|tts/.test(model)) return 'speech';
  if (/veo|sora/.test(model)) return 'generic-video';
  return 'seedance';
}

export function isEditRecipe(
  intent: SheetIntent,
  tool: PromptTool | undefined
): boolean {
  return (
    intent === 'edit' ||
    intent === 'reperform' ||
    intent === 'camera_only' ||
    (intent === 'put_in_shot' && tool === 'edit-video')
  );
}

/** One-click camera presets (spec section 5): fills the camera fields the user has not set. */
export const CAMERA_PRESETS: Readonly<Record<string, FieldMap>> = {
  'Front (locked, eye level)': {
    cam_size: 'Medium close-up',
    cam_angle: 'Eye level',
    cam_azimuth: 'Front',
    cam_move: 'Static, locked-off',
    cam_support: 'Tripod, locked',
  },
  'Aerial (high, slow descend)': {
    cam_height: 'Aerial (high above)',
    cam_angle: 'High angle',
    cam_focal: '24 mm wide',
    cam_move: 'Aerial / drone fly-over',
    cam_speed: 'Slow',
    cam_dir: 'Down',
    cam_support: 'Drone',
  },
  'Shadow-side pan': {
    cam_height: 'Chest',
    cam_azimuth: 'Side right (90 degrees)',
    cam_move: 'Pan',
    cam_speed: 'Slow',
    cam_dir: 'Right',
    cam_arc_deg: 15,
  },
  'Lower-right': {
    cam_height: 'Knee',
    cam_angle: 'Slightly low',
    cam_azimuth: 'Three-quarter right (45 degrees)',
    cam_move: 'Slow drift',
    cam_amount: 'Small',
  },
  'Slow push-in': {
    cam_size: 'Medium close-up',
    cam_move: 'Push-in (dolly in)',
    cam_speed: 'Very slow',
    cam_ease: 'Eases out (settles at the end)',
  },
  'Handheld selfie': {
    cam_support: 'Selfie arm',
    cam_angle: 'Selfie angle',
    cam_lens: 'Phone lens',
    cam_shake: 'Micro',
  },
  'Orbit reveal': {
    cam_move: 'Orbit / arc around subject',
    cam_arc_deg: 20,
    cam_speed: 'Slow',
    cam_cause: 'The camera moves, the subject holds still in the world',
  },
  'Over-the-shoulder follow': {
    cam_angle: 'Over-the-shoulder',
    cam_move: 'Follow / tracking',
    cam_support: 'Gimbal',
  },
  'Macro pull-back reveal': {
    cam_size: 'Macro',
    cam_move: 'Macro pull-back reveal',
    cam_lens: 'Macro lens',
    cam_aperture: 'f/2.8',
  },
  'Whip reveal': {
    cam_move: 'Whip pan',
    cam_speed: 'Fast',
  },
};

export interface ConflictRule {
  id: string;
  /** Lint rule that reports the same conflict (shared check). */
  lintId: 'L-L01' | 'L-C10' | 'DL-25';
  when: (f: FieldMap) => boolean;
  drop: FieldId;
  /** Shown when the resolver drops the cue. */
  note: string;
  /** Shown by the linter. */
  message: string;
  fix: string;
}

const NIGHT_GRADES: readonly string[] = [
  'Neon night',
  'Cool steel blue',
  'Cold steel (desaturated blue, crushed blacks)',
  'Cyberpunk neon (magenta and cyan)',
];
const WIDE_FOCALS: readonly string[] = [
  '8 mm (fisheye)',
  '14 mm ultra-wide',
  '18 mm',
  '24 mm wide',
];
const HIGH_KEY_GRADE = 'High-key clean';

/** The conflict rules of `apps/saas/modules/cinema/lib/compose-prompt.ts`, mapped onto the sheet's fields. */
export const CONFLICT_RULES: readonly ConflictRule[] = [
  {
    id: 'silhouette-high-key-grade',
    lintId: 'L-L01',
    when: (f) => f.lt_style === 'Silhouette' && f.col_lut === HIGH_KEY_GRADE,
    drop: 'col_lut',
    note: 'A silhouette fights a bright airy grade, so the grade was left out.',
    message: 'A silhouette fights a bright airy grade.',
    fix: 'Drop the grade',
  },
  {
    id: 'low-key-high-key-grade',
    lintId: 'L-L01',
    when: (f) =>
      f.lt_style === 'Low-key (dark, dramatic)' && f.col_lut === HIGH_KEY_GRADE,
    drop: 'col_lut',
    note: 'Low-key lighting fights a bright airy grade, so the grade was left out.',
    message: 'Low-key lighting fights a bright airy grade.',
    fix: 'Drop the grade',
  },
  {
    id: 'high-key-night-grade',
    lintId: 'L-L01',
    when: (f) =>
      f.lt_style === 'High-key (bright, few shadows)' &&
      typeof f.col_lut === 'string' &&
      NIGHT_GRADES.includes(f.col_lut),
    drop: 'col_lut',
    note: 'High-key lighting fights a night grade, so the grade was left out.',
    message: 'High-key lighting fights a night grade.',
    fix: 'Drop the grade',
  },
  {
    id: 'macro-wide-focal',
    lintId: 'L-C10',
    when: (f) =>
      f.cam_lens === 'Macro lens' &&
      typeof f.cam_focal === 'string' &&
      WIDE_FOCALS.includes(f.cam_focal),
    drop: 'cam_focal',
    note: 'A macro lens cannot be ultra-wide, so the focal length was left out.',
    message: 'A macro lens cannot be ultra-wide.',
    fix: 'Drop one cue: the focal length',
  },
  {
    id: 'tilt-shift-f11',
    lintId: 'L-C10',
    when: (f) =>
      f.cam_lens === 'Tilt-shift' && f.cam_aperture === 'f/11 (deep focus)',
    drop: 'cam_aperture',
    note: 'Tilt-shift needs a shallow plane of focus, so the f/11 aperture was left out.',
    message: 'Tilt-shift needs a shallow plane of focus; f/11 fights it.',
    fix: 'Drop one cue: the aperture',
  },
  {
    id: 'f11-telephoto',
    lintId: 'L-C10',
    when: (f) =>
      f.cam_aperture === 'f/11 (deep focus)' &&
      f.cam_focal === '135 mm telephoto',
    drop: 'cam_aperture',
    note: 'A 135mm lens at f/11 reads flat here, so the aperture was left out.',
    message: 'A 135mm lens at f/11 reads flat.',
    fix: 'Drop one cue: the aperture',
  },
  {
    id: 'macro-f16',
    lintId: 'L-C10',
    when: (f) =>
      f.cam_lens === 'Macro lens' &&
      f.cam_aperture === 'f/16+ (everything sharp)',
    drop: 'cam_aperture',
    note: 'A macro lens at f/16 loses its soft focus, so the aperture was left out.',
    message: 'A macro lens at f/16 loses its soft focus.',
    fix: 'Drop one cue: the aperture',
  },
  {
    id: 'fov-over-focal',
    lintId: 'DL-25',
    when: (f) =>
      f.cam_fov !== undefined &&
      f.cam_focal !== undefined &&
      f.cam_focal !== 'Not specified',
    drop: 'cam_focal',
    note: 'A field of view in degrees was picked, so the focal length was left out (the two say the same thing).',
    message:
      'A field of view and a focal length are both set; the field of view wins.',
    fix: 'Drop the focal length',
  },
  {
    id: '16mm-black-and-white',
    lintId: 'L-C10',
    when: (f) =>
      f.cam_body === '16mm film camera (visible grain, soft, textured)' &&
      f.col_lut === 'Black and white',
    drop: 'cam_body',
    note: 'Black and white already sets the film look, so the 16mm cue was left out.',
    message:
      'Black and white already sets the film look; the 16mm camera cue is redundant.',
    fix: 'Drop one cue: the camera body',
  },
];

function isEmptyValue(value: FieldValue | undefined): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

/** Removes empty and "nothing chosen" values from one field's value; undefined when nothing is left. */
function effectiveValue(
  id: FieldId,
  value: FieldValue
): FieldValue | undefined {
  const field = getField(id);
  if (field.kind === 'boolean') return value === true ? true : undefined;
  if (field.kind === 'number')
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : undefined;
  if (field.kind === 'beats')
    return Array.isArray(value) && value.length > 0 ? value : undefined;
  if (field.kind === 'multi') {
    const labels = (
      Array.isArray(value) ? (value as string[]) : [asText(value)]
    ).filter((label) => !isNeutralLabel(id, label));
    return labels.length > 0 ? labels : undefined;
  }
  if (isEmptyValue(value)) return undefined;
  const text = asText(value);
  if (field.kind === 'single' && isNeutralLabel(id, text)) return undefined;
  return field.kind === 'text' ? text.trim() : text;
}

function numberParam(raw: FieldMap, id: FieldId, fallback: number): number {
  const value = raw[id];
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number.parseFloat(value)
        : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
}

function stringParam(raw: FieldMap, id: FieldId, fallback: string): string {
  const value = raw[id];
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

export function resolve(
  sheet: PromptSheet,
  familyArg?: ModelFamily
): ResolvedSheet {
  const family = familyArg ?? familyOf(sheet);
  const tool = sheet.tool;
  const notes: ResolveNote[] = [];
  const raw = flattenSheet(sheet);
  if (sheet.variantId && raw.subj_variant === undefined)
    raw.subj_variant = sheet.variantId;

  // Expand a camera preset into the camera fields the user has not set.
  const working: FieldMap = { ...raw };
  const preset =
    typeof raw.cam_preset === 'string'
      ? CAMERA_PRESETS[raw.cam_preset]
      : undefined;
  if (preset) {
    for (const id of Object.keys(preset) as FieldId[]) {
      if (isEmptyValue(working[id])) {
        const value = preset[id];
        working[id] = typeof value === 'string' ? value.trim() : value;
      }
    }
  }

  // Drop empty and neutral values, in catalogue order so the result is stable.
  const fields: FieldMap = {};
  for (const def of CATALOG) {
    const value = working[def.id];
    if (value === undefined) continue;
    const effective = effectiveValue(def.id, value);
    if (effective !== undefined) fields[def.id] = effective;
  }

  // Drop fields this tool cannot take (matrix "-" in the spec).
  const toolKey = toolKeyOf(tool, family);
  for (const def of CATALOG) {
    if (fields[def.id] !== undefined && def.tools[toolKey] === '-')
      delete fields[def.id];
  }

  // One element, one source: a reference supplies the element, so the words are dropped.
  const references: ResolvedReference[] = (sheet.references ?? []).map(
    (ref) => ({
      ...ref,
      tag: `@${ref.id}`,
    })
  );
  for (const ref of references) {
    const elements =
      ref.inherit && ref.inherit.length > 0
        ? ref.inherit
        : (ROLE_DEFAULT_INHERIT[ref.role] ?? []);
    for (const element of elements) {
      for (const id of ELEMENT_FIELDS[element] ?? []) {
        if (fields[id] !== undefined) delete fields[id];
      }
    }
  }

  // Conflict rules read the values as the user set them, then drop the weaker cue.
  for (const rule of CONFLICT_RULES) {
    if (fields[rule.drop] !== undefined && rule.when(raw)) {
      delete fields[rule.drop];
      notes.push({
        id: rule.id,
        severity: 'warn',
        message: rule.note,
        field: rule.drop,
        ruleId: rule.lintId,
      });
    }
  }

  if (family === 'dop') {
    notes.push({
      id: 'dop-move-only',
      severity: 'info',
      message: 'DoP animates a still: describe only the move.',
    });
  }

  // Structural defaults: the one name for the subject, the speaker, and the output parameters.
  if (fields.subj_name === undefined) fields.subj_name = 'the presenter';
  if (fields.au_speaker === undefined)
    fields.au_speaker = asText(fields.subj_name);

  const audioMode = raw.au_mode;
  const params: ResolvedParams = {
    aspect: stringParam(raw, 'out_aspect', '9:16'),
    resolution: stringParam(raw, 'out_res', '1080p'),
    durationSeconds: numberParam(raw, 'tm_duration', 5),
    bitrate: stringParam(raw, 'out_bitrate', 'High'),
    draft: raw.out_draft === true,
    soundOn: !(typeof audioMode === 'string' && audioMode.startsWith('Silent')),
  };
  if (typeof raw.out_seed === 'number') params.seed = raw.out_seed;

  return {
    intent: sheet.intent,
    tool,
    family,
    edit: isEditRecipe(sheet.intent, tool),
    fields,
    raw,
    references,
    params,
    notes,
    route: routeFor(sheet, family),
  };
}

/** The label stored for a single-choice field, if it is one of the schema's options. */
export function optionLabel(
  id: FieldId,
  value: FieldValue | undefined
): string | undefined {
  return typeof value === 'string' && findOption(id, value) ? value : undefined;
}
