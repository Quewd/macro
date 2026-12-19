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

export type BuilderInput = {
  /** The user's own description. */
  text: string;
  /** Chosen settings by field id. */
  fields: Record<string, string>;
  model: ModelFamily;
};

/**
 * The prompt: the user's words, then the chosen settings compiled for the
 * model. Settings the compiler has no wording for are kept as plain lines, so
 * nothing the user chose is lost.
 */
export function buildPrompt({ text, fields, model }: BuilderInput): string {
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
  return [text.trim(), compiled, ...extras].filter(Boolean).join('\n');
}
