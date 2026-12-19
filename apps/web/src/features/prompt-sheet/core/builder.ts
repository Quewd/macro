import { compile } from './compile';
import { FIELD_DEFS } from './field-defs';
import type { ModelFamily, PromptSheet } from './types';

/** The settings the builder shows as simple panels, in order. */
export const BUILDER_PANELS: Record<string, readonly string[]> = {
  Camera: [
    'cam_move',
    'cam_speed',
    'cam_size',
    'cam_angle',
    'cam_focal',
    'cam_dir',
    'cam_start',
    'cam_end',
  ],
  Lighting: [
    'lt_time',
    'lt_style',
    'lt_source',
    'lt_quality',
    'lt_dir',
    'lt_kelvin',
  ],
  Look: [
    'st_look',
    'st_genre',
    'cam_dof',
    'col_palette',
    'col_contrast',
    'pst_grain',
  ],
  Format: [
    'out_aspect',
    'tm_duration',
    'out_res',
    'tm_fps',
    'out_text',
    'ct_avoid_text',
  ],
};

/** The models a prompt can be written for. */
export const BUILDER_MODELS: Record<ModelFamily, string> = {
  seedance: 'Seedance',
  kling: 'Kling',
  dop: 'Higgsfield DOP',
  'generic-video': 'Other video',
  'image-gpt': 'GPT Image',
  'image-gemini': 'Gemini Image',
  'image-flux': 'FLUX',
  'image-soul': 'Higgsfield Soul',
  speech: 'Speech',
};

/** Starting setups: a name and the settings it chooses. */
export const BUILDER_LOOKS: Record<string, Record<string, string>> = {
  'Street portrait': {
    cam_move: 'Follow / tracking',
    cam_size: 'Medium',
    cam_focal: '35 mm natural',
    lt_time: 'Golden hour',
    st_look: 'Cinematic film',
  },
  'Product detail': {
    cam_move: 'Push-in (dolly in)',
    cam_speed: 'Slow',
    cam_size: 'Macro',
    lt_quality: 'Soft, diffused',
    st_look: 'Commercial polish',
  },
  'Handheld UGC': {
    cam_move: 'Handheld',
    cam_size: 'Medium close-up',
    cam_angle: 'Eye level',
    lt_source: 'Window daylight',
    st_look: 'iPhone UGC',
  },
  Overhead: {
    cam_move: 'Static, locked-off',
    cam_angle: 'Top-down (overhead)',
    lt_quality: 'Soft, diffused',
    cam_dof: 'Deep focus, everything sharp',
  },
};

const LOOK_PATTERNS: readonly [string, RegExp][] = [
  ['Overhead', /\b(overhead|top.down|flat.lay|from above)\b/i],
  ['Handheld UGC', /\b(ugc|selfie|vlog|creator|unbox\w*|testimonial)\b/i],
  [
    'Product detail',
    /\b(bottle|product|watch|cosmetics?|perfume|soda|packaging|jewelry|macro|sneakers?)\b/i,
  ],
  ['Street portrait', /\b(street|walk\w*|crosswalk|city|portrait|sidewalk)\b/i],
];

/** The starting setup a description suggests, or '' when none fits. */
export function recommendLook(text: string): string {
  for (const [name, pattern] of LOOK_PATTERNS)
    if (pattern.test(text)) return name;
  return '';
}

/** What a reference image is for. */
export const REFERENCE_ROLES = {
  Framing: 'Follow the reference framing and subject placement.',
  Motion: 'Follow the reference camera movement and pacing.',
  Lighting: 'Match the reference light direction and shadow quality.',
  Palette: 'Use the reference colors.',
  Subject: 'Preserve the subject’s appearance and proportions.',
  Setting: 'Keep the background and layout from the reference.',
} as const;

export type ReferenceRoleName = keyof typeof REFERENCE_ROLES;

/** What was measured from a reference image. */
export type ImageSample = {
  palette: string[];
  light: 'dark' | 'mid-tone' | 'bright';
  tone: 'vivid' | 'muted';
  aspect: 'square' | 'landscape' | 'portrait';
};

export type BuilderReference = {
  role: ReferenceRoleName;
  sample?: ImageSample;
};

/** The sentence a reference adds to the prompt. */
export function describeReference(
  reference: BuilderReference,
  index: number
): string {
  const { role, sample } = reference;
  let line: string = REFERENCE_ROLES[role];
  if (role === 'Palette' && sample && sample.palette.length > 0)
    line = `Use a ${sample.tone} palette based on ${sample.palette.join(', ')}.`;
  if (role === 'Framing' && sample)
    line += ` Use its ${sample.aspect} composition.`;
  if (role === 'Lighting' && sample)
    line += ` Keep the ${sample.light} tonal range.`;
  return `Reference ${index + 1} — ${line}`;
}

/**
 * Colours, brightness and shape from an image's RGBA pixels: the five most
 * common colours (grouped coarsely), how bright and how vivid it is.
 */
export function sampleImage(
  pixels: ArrayLike<number>,
  width: number,
  height: number
): ImageSample {
  let total = 0;
  let brightness = 0;
  let colour = 0;
  const buckets = new Map<number, [number, number, number, number]>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r, g, b, a] = [
      pixels[i],
      pixels[i + 1],
      pixels[i + 2],
      pixels[i + 3],
    ];
    if (a < 96) continue;
    total += 1;
    brightness += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    colour += Math.max(r, g, b) - Math.min(r, g, b);
    const key = (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6);
    const bucket = buckets.get(key) ?? [0, 0, 0, 0];
    bucket[0] += 1;
    bucket[1] += r;
    bucket[2] += g;
    bucket[3] += b;
    buckets.set(key, bucket);
  }
  if (total === 0) throw new Error('Empty frame');
  const palette = [...buckets.values()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, 5)
    .map(
      ([n, ...rgb]) =>
        `#${rgb
          .map((c) =>
            Math.round(c / n)
              .toString(16)
              .padStart(2, '0')
          )
          .join('')}`
    );
  const mean = brightness / total;
  return {
    palette,
    light: mean < 85 ? 'dark' : mean > 168 ? 'bright' : 'mid-tone',
    tone: colour / total > 65 ? 'vivid' : 'muted',
    aspect:
      width === height ? 'square' : width > height ? 'landscape' : 'portrait',
  };
}

export type BuilderInput = {
  /** The user's own description. */
  text: string;
  /** Chosen settings by field id. */
  fields: Record<string, string>;
  model: ModelFamily;
  /** Reference images, as the roles they play and what was measured. */
  references?: BuilderReference[];
};

/** The most reference images a prompt takes. */
export const MAX_REFERENCES = 4;

/**
 * The prompt: the user's words, then the chosen settings compiled for the
 * model. Settings the compiler has no wording for are kept as plain lines, so
 * nothing the user chose is lost.
 */
export function buildPrompt({
  text,
  fields,
  model,
  references = [],
}: BuilderInput): string {
  const sheet: PromptSheet & Record<string, unknown> = {
    sheetVersion: '1.0.0',
    intent: 'create',
  };
  const active = FIELD_DEFS.filter(
    (def) => fields[def.id] !== undefined && fields[def.id] !== ''
  );
  for (const def of active) {
    if (!['shot', 'rig', 'post'].includes(def.stage) || def.id === 'intent')
      continue;
    let value: string | string[] | number = fields[def.id];
    if (def.kind === 'multi') value = [value];
    if (def.kind === 'number') value = Number(value);
    const stages = sheet as Record<
      string,
      Record<string, Record<string, unknown>> | undefined
    >;
    const stage = stages[def.stage] ?? {};
    stages[def.stage] = stage;
    const group = stage[def.group] ?? {};
    stage[def.group] = group;
    group[def.id] = value;
  }
  let compiled = '';
  let used = new Set<string>();
  if (active.length > 0) {
    try {
      const result = compile(sheet, model);
      compiled = result.prompt.replace(/^The presenter\.\s*/, '').trim();
      if (compiled) used = new Set(result.sections.flatMap((s) => s.fields));
    } catch {
      // Every selected setting is still kept as a plain line below.
    }
  }
  const extras = active
    .filter((def) => !used.has(def.id))
    .map((def) =>
      def.id === 'tm_duration'
        ? `${fields[def.id]} seconds`
        : `${def.title} — ${fields[def.id]}`
    );
  return [
    text.trim(),
    ...references.slice(0, MAX_REFERENCES).map(describeReference),
    compiled,
    ...extras,
  ]
    .filter(Boolean)
    .join('\n');
}
