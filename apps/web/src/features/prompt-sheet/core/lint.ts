/**
 * lint(sheet, route): every lint rule of COMPILE-RULES section 7 (50 rules), with its stable id,
 * severity, message and, where the rules define one, a one-click fix. Errors block Generate; warnings
 * show a notice with a fix; info is a note. Pure and deterministic.
 */
import {
  BANNED_TOKENS,
  BLOCKED_NAMES,
  CATALOG,
  moveInfo,
  ROLE_DEFAULT_INHERIT,
  ROLES_NEEDING_EXCLUSIONS,
} from './catalog';
import { compile, limitsFor } from './compile';
import {
  hasText,
  type LintContext,
  type LintHit,
  type LintRule,
  numbered,
  rawList,
  rawNum,
  rawStr,
  textOf,
  VIDEO_FAMILIES,
} from './lint-context';
import { MERGED_LINT_RULES } from './lint-merged';
import { CONFLICT_RULES, familyOf, resolve } from './resolve';
import { type RouteCapabilities, routeFor } from './routes';
import { asText, wordCount } from './text';
import type {
  Beat,
  FieldId,
  LintFinding,
  LintSeverity,
  PromptSheet,
} from './types';

export type { LintContext, LintHit, LintRule } from './lint-context';

const IDENTITY_WORD_FIELDS: readonly FieldId[] = [
  'subj_desc',
  'subj_age',
  'subj_hair',
  'subj_facial',
];

function identitySupplied(ctx: LintContext): boolean {
  return (
    ctx.sheet.variantId !== undefined ||
    rawStr(ctx, 'subj_variant') !== undefined ||
    rawStr(ctx, 'subj_source') === 'My Variant' ||
    (ctx.sheet.references ?? []).some(
      (ref) => ref.role === 'identity' || ref.kind === 'variant'
    )
  );
}

const ANCHOR_WORDS =
  /\b(\d{1,2}|twenties|thirties|forties|fifties|sixties|seventies|hair|beard|stubble|wearing|jacket|shirt|tee|hoodie|dress|suit|glasses|tattoo|scar|freckles|skin|eyes|curls|bald)\b/i;

const MOVE_KINDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bpan(s|ning)?\b/i, 'pan'],
  [/\btilt(s|ing)?\b/i, 'tilt'],
  [/\bdolly|push[- ]?in|pull[- ]?back|pull[- ]?out\b/i, 'dolly'],
  [/\bzoom(s|ing)?\b/i, 'zoom'],
  [/\borbit(s|ing)?\b|\barc around\b/i, 'orbit'],
  [/\bcrane\b|\bjib\b/i, 'crane'],
  [/\bwhip\b/i, 'whip'],
  [/\btrack(s|ing)?\b|\bfollow(s|ing)?\b/i, 'track'],
  [/\btruck(s|ing)?\b/i, 'truck'],
  [/\bpedestal\b/i, 'pedestal'],
  [/\broll(s|ing)?\b/i, 'roll'],
];

function moveKindsIn(text: string): Set<string> {
  const kinds = new Set<string>();
  for (const [pattern, kind] of MOVE_KINDS)
    if (pattern.test(text)) kinds.add(kind);
  return kinds;
}

const HANDHELD_SUPPORTS: readonly string[] = [
  'Handheld, steady',
  'Handheld, documentary',
  'Shoulder rig',
  'Chest / body mount',
  'Selfie arm',
];
const FIXED_SUPPORTS: readonly string[] = ['Tripod, locked', 'Monopod'];

/** Moves each support cannot physically do (lint L-C03). */
const SUPPORT_CANNOT: Readonly<Record<string, readonly string[]>> = {
  'Tripod, locked': [
    'Push-in (dolly in)',
    'Pull-back (dolly out)',
    'Dolly left or right (truck)',
    'Pedestal (rise or lower)',
    'Crane / jib',
    'Orbit / arc around subject',
    'Follow / tracking',
    'Backpedal ahead of subject',
    'Aerial / drone fly-over',
    'FPV swoop',
    'Helicopter shot',
    'Steadicam glide',
    'Gimbal glide',
  ],
  Monopod: [
    'Dolly left or right (truck)',
    'Crane / jib',
    'Orbit / arc around subject',
    'Aerial / drone fly-over',
    'FPV swoop',
    'Helicopter shot',
  ],
  Slider: [
    'Orbit / arc around subject',
    'Crane / jib',
    'Aerial / drone fly-over',
    'FPV swoop',
    'Helicopter shot',
  ],
  Drone: ['Handheld', 'Pedestal (rise or lower)', 'Macro pull-back reveal'],
  'Selfie arm': [
    'Crane / jib',
    'Aerial / drone fly-over',
    'Helicopter shot',
    'Dolly left or right (truck)',
  ],
};

const DIM_TIMES: readonly string[] = [
  'Pre-dawn',
  'Dusk',
  'Night',
  'Late night, only lamps',
];
const DIM_LEVELS: readonly string[] = [
  'Candlelit, about 10 lux',
  'Dim lamp, about 450 lm bulb (about 50 lux)',
  'Evening living room, about 100 lux',
];
const CLOSE_SIZES: readonly string[] = [
  'Close-up',
  'Extreme close-up',
  'Macro',
  'Insert / detail',
];
const WIDE_SIZES: readonly string[] = ['Extreme wide', 'Wide / establishing'];
const WIDE_FOCALS: readonly string[] = [
  '8 mm (fisheye)',
  '14 mm ultra-wide',
  '18 mm',
];
const LONG_FOCALS: readonly string[] = [
  '135 mm telephoto',
  '200 mm+ long lens',
];
const COOL_KELVINS: readonly string[] = [
  '5600 K daylight',
  '6500 K overcast',
  '7500 K shade',
  '9000 K blue hour',
];
const WARM_KELVINS: readonly string[] = [
  '1900 K candle',
  '2700 K warm bulb',
  '3200 K tungsten',
];
const WARM_SOURCES: readonly string[] = [
  'Tungsten practical lamp',
  'Candle / firelight',
  'Fairy lights',
];
const DAY_SOURCES: readonly string[] = [
  'Window daylight',
  'Skylight',
  'Hard direct sun',
];
const WARDROBE_WORDS =
  /\b(jacket|coat|shirt|tee|t-shirt|hoodie|dress|suit|hat|cap|beanie|glasses|sunglasses|sweater|cardigan|blazer|polo|turtleneck|henley)\b/i;
const HAIR_WORDS = /\b(hair|haircut|bald|beard|ponytail|braid|curls)\b/i;
const PLACE_WORDS =
  /\b(office|kitchen|street|beach|forest|rooftop|gym|studio room|living room)\b/i;
const LIGHT_WORDS = /\b(sunset|golden hour|neon|candle|night|dark|moody)\b/i;
const EMOTION_EFFECTS =
  /\b(glowing eyes|eyes glow(ing)?|burning eyes|eyes on fire|laser eyes|tears of blood|fiery gaze|radiating rage|steam from (the )?ears)\b/i;
const VAGUE_NEGATIVE =
  /\b(no|avoid|without)\s+(errors?|mistakes?|bad|artifacts?|problems?|issues?|glitches|flaws|anything wrong)\b/i;
const PRONOUNS =
  /\b(he|she|him|her|his|hers|the man|the woman|the guy|the girl|the boy|the lady)\b/i;
const SAYS_WITHOUT_QUOTES =
  /\b(?:says|say|said|saying|whispers|shouts|asks)\b\s*[:,]?\s*(?!["“«'])\S/i;
const NUMBERED_SUBJECT =
  /\b(man|woman|person|guy|girl|subject|character|people|actor|boy)\s*#?\d+\b/i;

function isPlayingVideo(ctx: LintContext): boolean {
  return ctx.isVideo;
}

function durationOf(ctx: LintContext): number {
  return ctx.r.params.durationSeconds;
}

function refsOf(ctx: LintContext) {
  return ctx.sheet.references ?? [];
}

function effectiveInherit(ref: {
  role: keyof typeof ROLE_DEFAULT_INHERIT;
  inherit?: readonly string[];
}): readonly string[] {
  return ref.inherit && ref.inherit.length > 0
    ? ref.inherit
    : (ROLE_DEFAULT_INHERIT[ref.role] ?? []);
}

/** The 50 rules of COMPILE-RULES section 7. */
export const CORE_LINT_RULES: readonly LintRule[] = [
  // ----- Subject -----
  {
    id: 'L-S01',
    severity: 'error',
    description: 'No subject',
    check: (ctx) => {
      if (ctx.sheet.intent === 'tts' || ctx.sheet.intent === 'speak') return [];
      const refs = refsOf(ctx);
      const has =
        ctx.raw.subj_name !== undefined ||
        hasText(ctx, [
          'subj_desc',
          'act_main',
          'act_type',
          'subj_prop',
          'br_product',
          'subj_variant',
        ]) ||
        ctx.sheet.variantId !== undefined ||
        refs.some((ref) =>
          [
            'identity',
            'product',
            'first_frame',
            'edit_master',
            'continuation',
            'composition',
          ].includes(ref.role)
        );
      return has
        ? []
        : [
            {
              message: 'Nothing says who or what is in the shot.',
              fieldIds: ['subj_name'],
              fix: 'Ask "Who or what is in it?"',
            },
          ];
    },
  },
  {
    id: 'L-S02',
    severity: 'warn',
    description:
      'Face, age or hair described in words while an identity reference or Variant exists',
    check: (ctx) => {
      if (!identitySupplied(ctx)) return [];
      const set = IDENTITY_WORD_FIELDS.filter(
        (id) =>
          ctx.raw[id] !== undefined && ctx.raw[id] !== 'As in the reference'
      );
      return set.length > 0
        ? [
            {
              message:
                'A reference already supplies the face, so these words are ignored (one element, one source).',
              fieldIds: set,
              fix: 'Remove the words',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-S03',
    severity: 'warn',
    description:
      'Real-person reference without a Variant, own footage or consent tick',
    check: (ctx) => {
      const real = refsOf(ctx).some(
        (ref) =>
          ref.role === 'identity' &&
          (ref.kind === 'image' || ref.kind === 'video')
      );
      const covered =
        ctx.sheet.variantId !== undefined ||
        refsOf(ctx).some((ref) => ref.kind === 'variant') ||
        rawStr(ctx, 'subj_source') === 'My own video take' ||
        ctx.raw.sf_consent === true;
      return real && !covered
        ? [
            {
              message:
                "A real person's likeness needs your Variant, your own footage or the consent tick.",
              fieldIds: ['sf_consent'],
              fix: 'Tick consent / use your Variant',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-S04',
    severity: 'warn',
    description: 'Celebrity, franchise or brand name in any field',
    check: (ctx) => {
      const all = ctx.texts.map((t) => t.text.toLowerCase()).join(' \n ');
      const found = BLOCKED_NAMES.filter((name) =>
        new RegExp(
          `(^|[^a-z])${name.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}([^a-z]|$)`
        ).test(all)
      );
      return found.length > 0
        ? [
            {
              message: `A name that may be blocked after a full render: ${found.join(', ')}.`,
              fix: 'Replace with a generic description',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-S05',
    severity: 'warn',
    description: 'Subject described only by adjectives',
    check: (ctx) => {
      const desc = rawStr(ctx, 'subj_desc');
      return desc && !ANCHOR_WORDS.test(desc) && !identitySupplied(ctx)
        ? [
            {
              message: 'The subject is described by adjectives only.',
              fieldIds: ['subj_desc'],
              fix: 'Add age range, hair, clothing, one feature',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-S06',
    severity: 'warn',
    description: 'Subject named two ways ("he", "the man")',
    check: (ctx) => {
      const ids = [
        'act_main',
        'act_interact',
        'act_start',
        'act_end',
        'subj_prop',
        'notes',
        'ct_critical',
        ...numbered('beat:', ['action']),
      ];
      const text = ctx.texts
        .filter((t) => ids.includes(t.id) || t.id.startsWith('beat:'))
        .map((t) => t.text)
        .join(' \n ');
      const name = asText(ctx.r.fields.subj_name).toLowerCase();
      const match = PRONOUNS.exec(text);
      return match && match[0].toLowerCase() !== name
        ? [
            {
              message: `The subject is called "${name}" and also "${match[0]}".`,
              fieldIds: ['subj_name'],
              fix: 'Use one name',
            },
          ]
        : [];
    },
  },
  // ----- Camera -----
  {
    id: 'L-C01',
    severity: 'error',
    description: 'Two or more camera moves without timestamped beats',
    check: (ctx) => {
      if (ctx.beats.length >= 2 || rawStr(ctx, 'mv_second')) return [];
      const kinds = new Set<string>();
      const move = rawStr(ctx, 'cam_move');
      const info = move ? moveInfo(move) : undefined;
      if (info) for (const kind of moveKindsIn(info.plain)) kinds.add(kind);
      for (const kind of moveKindsIn(
        textOf(ctx, [
          'cam_start',
          'cam_end',
          'notes',
          'act_main',
          'ct_critical',
        ])
      ))
        kinds.add(kind);
      return kinds.size >= 2
        ? [
            {
              message: `Two camera moves (${[...kinds].join(', ')}) need timestamped beats.`,
              fieldIds: ['cam_move'],
              fix: 'Keep one, or split into beats',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-C02',
    severity: 'warn',
    description: 'Support and move disagree',
    check: (ctx) => {
      const support = rawStr(ctx, 'cam_support');
      const move = rawStr(ctx, 'cam_move');
      const locked =
        move === 'Static, locked-off' ||
        rawStr(ctx, 'cam_match') === 'Locked-off, no movement';
      if (support && HANDHELD_SUPPORTS.includes(support) && locked) {
        return [
          {
            message: 'A handheld support cannot give a locked-off frame.',
            fieldIds: ['cam_support', 'cam_move'],
            fix: 'Pick a matching pair',
          },
        ];
      }
      if (support && FIXED_SUPPORTS.includes(support) && move === 'Handheld') {
        return [
          {
            message: 'A locked support cannot give a handheld move.',
            fieldIds: ['cam_support', 'cam_move'],
            fix: 'Pick a matching pair',
          },
        ];
      }
      return [];
    },
  },
  {
    id: 'L-C03',
    severity: 'warn',
    description: 'Support cannot do the move',
    check: (ctx) => {
      const support = rawStr(ctx, 'cam_support');
      const move = rawStr(ctx, 'cam_move');
      if (support && move && SUPPORT_CANNOT[support]?.includes(move)) {
        return [
          {
            message: `${support} cannot do ${move}.`,
            fieldIds: ['cam_support', 'cam_move'],
            fix: 'Change support',
          },
        ];
      }
      return [];
    },
  },
  {
    id: 'L-C04',
    severity: 'info',
    description: 'No camera move named',
    check: (ctx) => {
      if (!isPlayingVideo(ctx) || ctx.r.edit) return [];
      const named =
        rawStr(ctx, 'cam_move') ||
        rawStr(ctx, 'cam_match') ||
        rawStr(ctx, 'cam_preset') ||
        ctx.beats.some((b) => b.camera);
      return named
        ? []
        : [
            {
              message: 'No camera move is named.',
              fieldIds: ['cam_move'],
              fix: 'Name one or "locked-off"',
            },
          ];
    },
  },
  {
    id: 'L-C05',
    severity: 'warn',
    description: 'Move without direction where one is needed',
    check: (ctx) => {
      const move = rawStr(ctx, 'cam_move');
      const info = move ? moveInfo(move) : undefined;
      const matched = (rawStr(ctx, 'cam_match') ?? '').startsWith('Match');
      return info?.needsDirection && !rawStr(ctx, 'cam_dir') && !matched
        ? [
            {
              message: `${info.plain} needs a direction.`,
              fieldIds: ['cam_dir'],
              fix: 'Add direction',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-C06',
    severity: 'warn',
    description: 'Reveal move without start and end framing',
    check: (ctx) => {
      const move = rawStr(ctx, 'cam_move');
      const info = move ? moveInfo(move) : undefined;
      const reveal =
        info?.reveal === true ||
        rawStr(ctx, 'cam_amount') === 'Full reveal (empty to full framing)';
      return reveal && (!rawStr(ctx, 'cam_start') || !rawStr(ctx, 'cam_end'))
        ? [
            {
              message: 'A reveal needs a start framing and an end framing.',
              fieldIds: ['cam_start', 'cam_end'],
              fix: 'Add them',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-C07',
    severity: 'info',
    description: 'ND filter picked in dim light',
    check: (ctx) => {
      const nd = rawStr(ctx, 'cam_nd');
      if (!nd || nd === 'None') return [];
      const dim =
        DIM_TIMES.includes(rawStr(ctx, 'lt_time') ?? '') ||
        DIM_LEVELS.includes(rawStr(ctx, 'lt_level') ?? '');
      return dim
        ? [
            {
              message: 'An ND filter cuts light; the scene is already dim.',
              fieldIds: ['cam_nd'],
              fix: 'Explain / remove',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-C08',
    severity: 'warn',
    description: 'Camera-only edit where only the size changes',
    check: (ctx) => {
      if (ctx.sheet.intent !== 'camera_only') return [];
      const moved =
        rawStr(ctx, 'cam_move') &&
        rawStr(ctx, 'cam_move') !== 'Static, locked-off';
      const angled =
        rawStr(ctx, 'cam_angle') ||
        rawStr(ctx, 'cam_height') ||
        rawNum(ctx, 'cam_height_cm') !== undefined ||
        rawNum(ctx, 'cam_azimuth_deg') !== undefined ||
        rawNum(ctx, 'cam_arc_deg') !== undefined ||
        (rawStr(ctx, 'cam_azimuth') && rawStr(ctx, 'cam_azimuth') !== 'Front');
      return rawStr(ctx, 'cam_size') && !moved && !angled
        ? [
            {
              message: 'A crop is not a new angle.',
              fieldIds: ['cam_size'],
              fix: 'Add an angle or position change',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-C09',
    severity: 'warn',
    description: 'Focal length and shot size disagree',
    check: (ctx) => {
      const focal = rawStr(ctx, 'cam_focal') ?? '';
      const size = rawStr(ctx, 'cam_size') ?? '';
      const bad =
        (WIDE_FOCALS.includes(focal) && CLOSE_SIZES.includes(size)) ||
        (LONG_FOCALS.includes(focal) && WIDE_SIZES.includes(size));
      return bad
        ? [
            {
              message: `${focal} and ${size.toLowerCase()} fight each other.`,
              fieldIds: ['cam_focal', 'cam_size'],
              fix: 'Suggest 50 to 85 mm',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-C10',
    severity: 'warn',
    description:
      'Focal length, aperture or body combination the model cannot read together',
    check: (ctx) =>
      CONFLICT_RULES.filter(
        (rule) => rule.lintId === 'L-C10' && rule.when(ctx.raw)
      ).map((rule) => ({
        message: rule.message,
        fieldIds: [rule.drop],
        fix: rule.fix,
      })),
  },
  // ----- Light and colour -----
  {
    id: 'L-L01',
    severity: 'warn',
    description: 'Silhouette or low-key with a high-key grade',
    check: (ctx) =>
      CONFLICT_RULES.filter(
        (rule) => rule.lintId === 'L-L01' && rule.when(ctx.raw)
      ).map((rule) => ({
        message: rule.message,
        fieldIds: [rule.drop, 'lt_style'],
        fix: rule.fix,
      })),
  },
  {
    id: 'L-L02',
    severity: 'warn',
    description: 'Locked field contradicted by notes',
    check: (ctx) => {
      const locks = ctx.sheet.locks ?? {};
      const notes = textOf(ctx, [
        'notes',
        'act_main',
        'env_desc',
        'ct_critical',
      ]);
      const hits: LintHit[] = [];
      const check = (
        names: readonly string[],
        pattern: RegExp,
        fields: FieldId[],
        what: string
      ) => {
        if (names.some((n) => locks[n] === 'keep') && pattern.test(notes)) {
          hits.push({
            message: `${what} is locked but the notes change it.`,
            fieldIds: fields,
            fix: 'Unlock or edit the note',
          });
        }
      };
      check(
        ['wardrobe', 'subj_top', 'subj_outer', 'subj_head', 'subj_eyewear'],
        WARDROBE_WORDS,
        ['subj_top'],
        'Wardrobe'
      );
      check(
        ['hair', 'subj_hair', 'subj_facial'],
        HAIR_WORDS,
        ['subj_hair'],
        'Hair'
      );
      check(
        ['place', 'env_type', 'env_lock'],
        PLACE_WORDS,
        ['env_type'],
        'The place'
      );
      check(['lighting', 'lt_keep'], LIGHT_WORDS, ['lt_keep'], 'The light');
      return hits;
    },
  },
  {
    id: 'L-L03',
    severity: 'warn',
    description: 'Kelvin and light source disagree',
    check: (ctx) => {
      const kelvin = rawStr(ctx, 'lt_kelvin') ?? '';
      if (kelvin.startsWith('Mixed')) return [];
      const sources = rawList(ctx, 'lt_source');
      const coolWithWarm =
        COOL_KELVINS.includes(kelvin) &&
        sources.some((s) => WARM_SOURCES.includes(s));
      const warmWithDay =
        WARM_KELVINS.includes(kelvin) &&
        sources.some((s) => DAY_SOURCES.includes(s));
      return coolWithWarm || warmWithDay
        ? [
            {
              message: 'The colour temperature and the light source disagree.',
              fieldIds: ['lt_kelvin', 'lt_source'],
              fix: 'Choose mixed',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-L04',
    severity: 'info',
    description: 'Scene with no colour, material and light anchor',
    check: (ctx) => {
      if (ctx.family === 'speech' || ctx.family === 'dop') return [];
      const colour =
        hasText(ctx, ['col_palette', 'col_lut', 'st_stock']) ||
        rawStr(ctx, 'pst_lut') !== undefined;
      const material = hasText(ctx, [
        'env_dress',
        'env_desc',
        'subj_top',
        'subj_prop',
      ]);
      const light = ['lt_time', 'lt_source', 'lt_style', 'lt_kelvin'].some(
        (id) => ctx.raw[id as FieldId] !== undefined
      );
      return !colour && !material && !light
        ? [
            {
              message: 'The scene has no colour, material or light anchor.',
              fix: 'Add a colour, a material and a light',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-L05',
    severity: 'info',
    description: 'Real LUT afterwards chosen, so colour words are kept light',
    check: (ctx) =>
      rawStr(ctx, 'pst_grade_where') === 'Real LUT applied afterwards (exact)'
        ? [
            {
              message:
                'A real LUT is applied afterwards, so colour words are kept light.',
              fieldIds: ['pst_grade_where'],
            },
          ]
        : [],
  },
  // ----- References -----
  {
    id: 'L-R01',
    severity: 'error',
    description: 'Reference without a role',
    check: (ctx) => {
      const bad = refsOf(ctx).filter((ref) => !ref.role);
      return bad.length > 0
        ? [
            {
              message: `${bad.map((r) => r.id).join(', ')} has no role.`,
              fix: 'Pick a role',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-R02',
    severity: 'warn',
    description: 'Reference role needs an exclusion list and it is empty',
    check: (ctx) => {
      const bad = refsOf(ctx).filter(
        (ref) =>
          ROLES_NEEDING_EXCLUSIONS.has(ref.role) &&
          !(ref.doNotInherit && ref.doNotInherit.length > 0)
      );
      return bad.length > 0
        ? [
            {
              message: `${bad.map((r) => r.id).join(', ')} has no do-not-inherit list.`,
              fix: 'Fill do-not-inherit',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-R03',
    severity: 'warn',
    description: 'Two references claim the same element',
    check: (ctx) => {
      const claims = new Map<
        string,
        Array<{ id: string; priority: number | undefined }>
      >();
      for (const ref of refsOf(ctx)) {
        if (
          ['first_frame', 'last_frame', 'edit_master', 'continuation'].includes(
            ref.role
          )
        )
          continue;
        for (const element of effectiveInherit(ref)) {
          const list = claims.get(element) ?? [];
          list.push({ id: ref.id, priority: ref.priority });
          claims.set(element, list);
        }
      }
      const hits: LintHit[] = [];
      for (const [element, list] of [...claims.entries()].sort((a, b) =>
        a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0
      )) {
        if (list.length < 2) continue;
        const priorities = list.map((c) => c.priority);
        const distinct =
          priorities.every((p) => p !== undefined) &&
          new Set(priorities).size === priorities.length;
        if (!distinct)
          hits.push({
            message: `${list.map((c) => c.id).join(' and ')} both claim ${element.replace(/_/g, ' ')}.`,
            fix: 'Set priority',
          });
      }
      return hits;
    },
  },
  {
    id: 'L-R04',
    severity: 'warn',
    description: "More than 5 references or over the route's cap",
    check: (ctx) => {
      const n = refsOf(ctx).filter(
        (ref) =>
          ![
            'first_frame',
            'last_frame',
            'edit_master',
            'continuation',
          ].includes(ref.role) &&
          ref.kind !== 'video' &&
          ref.kind !== 'audio'
      ).length;
      return n > 5 || n > ctx.route.maxReferences
        ? [
            {
              message: `${n} reference images; this route takes ${Math.min(5, ctx.route.maxReferences)}.`,
              fix: 'Remove or split',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-R05',
    severity: 'error',
    description:
      '"Match the reference camera" without a video reference with role camera_motion',
    check: (ctx) => {
      const wants =
        rawStr(ctx, 'cam_match') ===
        "Match the reference video's camera exactly";
      const has = refsOf(ctx).some(
        (ref) => ref.kind === 'video' && ref.role === 'camera_motion'
      );
      return wants && !has
        ? [
            {
              message:
                'Match-the-camera needs a video reference with the camera_motion role.',
              fieldIds: ['cam_match'],
              fix: 'Add the video or write the move',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-R06',
    severity: 'warn',
    description: 'The route cannot take this reference kind',
    check: (ctx) => {
      const refs = refsOf(ctx);
      const hits: LintHit[] = [];
      const video = refs.filter(
        (ref) =>
          ref.kind === 'video' &&
          ref.role !== 'edit_master' &&
          ref.role !== 'continuation'
      );
      const audio = refs.filter((ref) => ref.kind === 'audio');
      if (video.length > 0 && !ctx.route.takesVideoReference) {
        hits.push({
          message: `${ctx.route.model} cannot take a video reference; ${video.map((r) => r.id).join(', ')} is written in words instead.`,
          fix: 'Say what is converted to words',
        });
      }
      if (audio.length > 0 && !ctx.route.takesAudioReference) {
        hits.push({
          message: `${ctx.route.model} cannot take an audio reference; ${audio.map((r) => r.id).join(', ')} is dropped.`,
          fix: 'Say what is converted to words',
        });
      }
      const frames = refs.some(
        (ref) => ref.role === 'first_frame' || ref.role === 'last_frame'
      );
      const images = refs.some(
        (ref) =>
          ref.kind !== 'video' &&
          ref.kind !== 'audio' &&
          ref.role !== 'first_frame' &&
          ref.role !== 'last_frame'
      );
      if (ctx.route.framesOrReferences && frames && images) {
        hits.push({
          message:
            'Frames and reference images cannot ride together; the reference images are dropped.',
          fix: 'Say what is converted to words',
        });
      }
      return hits;
    },
  },
  {
    id: 'L-R07',
    severity: 'error',
    description: 'Frames mode combined with a video or audio reference',
    check: (ctx) => {
      const refs = refsOf(ctx);
      const frames = refs.some(
        (ref) => ref.role === 'first_frame' || ref.role === 'last_frame'
      );
      const media = refs.some(
        (ref) => ref.kind === 'video' || ref.kind === 'audio'
      );
      return ctx.family === 'seedance' && frames && media
        ? [
            {
              message:
                'Start or end frames cannot be combined with a video or audio reference (the provider answers 422).',
              fix: 'Use references mode',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-R08',
    severity: 'warn',
    description: 'Image-to-video prompt re-describes what the image shows',
    check: (ctx) => {
      if (!refsOf(ctx).some((ref) => ref.role === 'first_frame')) return [];
      const redescribed: FieldId[] = (
        [
          'subj_desc',
          'subj_hair',
          'subj_facial',
          'subj_top',
          'subj_outer',
          'env_type',
          'env_desc',
          'env_dress',
        ] as const
      ).filter(
        (id) =>
          ctx.raw[id] !== undefined && ctx.raw[id] !== 'As in the reference'
      );
      return redescribed.length > 0
        ? [
            {
              message:
                'The first frame already shows this; describing it again fights the image.',
              fieldIds: redescribed,
              fix: 'Remove',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-R09',
    severity: 'warn',
    description: 'Subjects numbered ("woman 2")',
    check: (ctx) => {
      const hit = ctx.texts.find((t) => NUMBERED_SUBJECT.test(t.text));
      return hit
        ? [
            {
              message:
                'Subjects are numbered; models read the digit as a different person.',
              fieldIds: [hit.id],
              fix: 'Use letters or names',
            },
          ]
        : [];
    },
  },
  // ----- Audio -----
  {
    id: 'L-A01',
    severity: 'warn',
    description: 'Audio block missing',
    check: (ctx) => {
      if (!isPlayingVideo(ctx) || ctx.r.edit || ctx.family === 'dop') return [];
      const any = (Object.keys(ctx.raw) as FieldId[]).some((id) =>
        id.startsWith('au_')
      );
      return any
        ? []
        : [
            {
              message: 'Nothing says what the audio is.',
              fieldIds: ['au_mode'],
              fix: 'Add audio line / exclusion',
            },
          ];
    },
  },
  {
    id: 'L-A02',
    severity: 'error',
    description: 'Dialogue but sound off',
    check: (ctx) =>
      rawStr(ctx, 'au_dialogue') &&
      (rawStr(ctx, 'au_mode') ?? '').startsWith('Silent')
        ? [
            {
              message: 'There are words to say but the sound is off.',
              fieldIds: ['au_dialogue', 'au_mode'],
              fix: 'Turn sound on',
            },
          ]
        : [],
  },
  {
    id: 'L-A03',
    severity: 'warn',
    description: 'More than 2.5 words per second',
    check: (ctx) => {
      const words = rawStr(ctx, 'au_dialogue');
      if (!words || !isPlayingVideo(ctx)) return [];
      const perSecond = wordCount(words) / Math.max(1, durationOf(ctx));
      return perSecond > 2.5
        ? [
            {
              message: `${perSecond.toFixed(1)} words per second is too fast to speak.`,
              fieldIds: ['au_dialogue', 'tm_duration'],
              fix: 'Shorten or choose 10 s',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-A04',
    severity: 'warn',
    description: 'Music reference with "no background music"',
    check: (ctx) => {
      const music =
        refsOf(ctx).some((ref) => ref.role === 'music') ||
        rawStr(ctx, 'pst_music_mode') === 'Reference track (audio reference)';
      return music && rawList(ctx, 'ct_avoid').includes('Background music')
        ? [
            {
              message:
                'A music reference and a ban on background music cancel each other.',
              fieldIds: ['ct_avoid'],
              fix: 'Drop the ban',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-A05',
    severity: 'warn',
    description: 'Dialogue not in quotes',
    check: (ctx) => {
      const ids = ['act_main', 'act_interact', 'notes', 'ct_critical'];
      const hit = ctx.texts.find(
        (t) =>
          (ids.includes(t.id) || t.id.startsWith('beat:')) &&
          SAYS_WITHOUT_QUOTES.test(t.text)
      );
      return hit
        ? [
            {
              message: 'Spoken words must be in quotes.',
              fieldIds: [hit.id],
              fix: 'Quote it',
            },
          ]
        : [];
    },
  },
  // ----- Budget and negatives -----
  {
    id: 'L-N01',
    severity: 'warn',
    description: 'Over the word budget after trimming',
    check: (ctx) => {
      const limits = limitsFor(ctx.family, ctx.r);
      const words = ctx.compiled.wordCount;
      if (
        words > limits.hardWords ||
        ctx.compiled.dropped.some((d) => d.reason === 'cap')
      ) {
        return [
          {
            message: `The prompt hit the hard cap of ${limits.hardWords} words / ${limits.hardBytes} bytes and was cut.`,
            fix: 'Trim',
            severity: 'error',
          },
        ];
      }
      return words > limits.softWords
        ? [
            {
              message: `${words} words after trimming; the budget is ${limits.softWords}.`,
              fix: 'Trim',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-N02',
    severity: 'info',
    description: 'Fields left out to fit the budget',
    check: (ctx) => {
      const ids = ctx.compiled.dropped
        .filter((d) => d.reason === 'budget')
        .map((d) => d.id);
      return ids.length > 0
        ? [
            {
              message: `Left out to fit the budget (kept in the sheet): ${ids.join(', ')}.`,
              fieldIds: ids,
              fix: 'List them',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-N03',
    severity: 'warn',
    description: 'More than 5 negatives, or a vague one',
    check: (ctx) => {
      const count =
        rawList(ctx, 'ct_avoid').length +
        (rawStr(ctx, 'ct_avoid_text') ?? '')
          .split(/[,;]/)
          .filter((p) => p.trim().length > 0).length;
      const vague = VAGUE_NEGATIVE.test(
        textOf(ctx, ['ct_avoid_text', 'notes', 'ct_critical'])
      );
      return count > 5 || vague
        ? [
            {
              message: vague
                ? 'A vague negative does nothing.'
                : `${count} negatives; five is the most.`,
              fieldIds: ['ct_avoid', 'ct_avoid_text'],
              fix: 'Keep targeted',
            },
          ]
        : [];
    },
  },
  // ----- Timing -----
  {
    id: 'L-T01',
    severity: 'warn',
    description: '5 or more beats',
    check: (ctx) =>
      ctx.beats.length >= 5
        ? [
            {
              message: `${ctx.beats.length} beats collapse; use 3 or 4.`,
              fieldIds: ['tm_beats'],
              fix: 'Merge to 3 or 4',
            },
          ]
        : [],
  },
  {
    id: 'L-T02',
    severity: 'warn',
    description: 'Gaps or overlaps, or beats outside the duration',
    check: (ctx) => {
      const beats = ctx.beats;
      if (beats.length === 0) return [];
      let bad = false;
      beats.forEach((beat, i) => {
        if (
          !Number.isInteger(beat.t0) ||
          !Number.isInteger(beat.t1) ||
          beat.t1 <= beat.t0
        )
          bad = true;
        if (i === 0 && beat.t0 !== 0) bad = true;
        const prev = beats[i - 1];
        if (prev && beat.t0 !== prev.t1) bad = true;
      });
      const last = beats[beats.length - 1];
      if (last && last.t1 !== durationOf(ctx)) bad = true;
      return bad
        ? [
            {
              message:
                'Beats must be contiguous whole seconds, start at 0 and end at the duration.',
              fieldIds: ['tm_beats', 'tm_duration'],
              fix: 'Fix times',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-T03',
    severity: 'warn',
    description: 'Beat shorter than 3 s',
    check: (ctx) =>
      ctx.beats.some((b) => b.t1 - b.t0 < 3)
        ? [
            {
              message: 'A beat is shorter than 3 seconds.',
              fieldIds: ['tm_beats'],
              fix: 'Merge',
            },
          ]
        : [],
  },
  {
    id: 'L-T04',
    severity: 'info',
    description: 'Timestamps on an edit',
    check: (ctx) =>
      ctx.r.edit && ctx.beats.length > 0
        ? [
            {
              message:
                'Sources disagree on timestamps in edits; they are kept as written.',
              fieldIds: ['tm_beats'],
            },
          ]
        : [],
  },
  // ----- Text, tokens and style -----
  {
    id: 'L-X01',
    severity: 'warn',
    description: 'On-screen text over 4 words, or brand names as text',
    check: (ctx) => {
      const text = [
        rawStr(ctx, 'out_text_exact'),
        rawStr(ctx, 'img_text'),
      ].filter((t): t is string => t !== undefined);
      const brand = (rawStr(ctx, 'br_product') ?? '').toLowerCase();
      const hits = text.filter(
        (t) =>
          wordCount(t) > 4 ||
          /[™®]/.test(t) ||
          (brand.length > 0 && t.toLowerCase().includes(brand))
      );
      return hits.length > 0
        ? [
            {
              message:
                'On-screen text must be short and never a brand name; models misspell it.',
              fieldIds: ['out_text_exact', 'img_text'],
              fix: 'Add in post',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-X03',
    severity: 'info',
    description: 'Em-dash in prompt',
    check: (ctx) => {
      const hit = ctx.texts.find((t) => /[–—]/.test(t.text));
      return hit
        ? [
            {
              message:
                'A dash can make later content ignored; the compiler writes a comma instead.',
              fieldIds: [hit.id],
              fix: 'Replace with comma',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-J01',
    severity: 'warn',
    description: 'Banned quality tokens',
    check: (ctx) => {
      const hit = ctx.texts.find((t) =>
        BANNED_TOKENS.some((pattern) => pattern.test(t.text))
      );
      return hit
        ? [
            {
              message:
                'Quality tokens like masterpiece or 8k do nothing on video models.',
              fieldIds: [hit.id],
              fix: 'Use camera/light words',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-E01',
    severity: 'warn',
    description: 'Intense emotion words that render as effects',
    check: (ctx) => {
      const hit = ctx.texts.find((t) => EMOTION_EFFECTS.test(t.text));
      return hit
        ? [
            {
              message:
                'This wording renders as a visual effect, not an emotion.',
              fieldIds: [hit.id],
              fix: 'Describe the face plainly',
            },
          ]
        : [];
    },
  },
  // ----- Output and routes -----
  {
    id: 'L-D01',
    severity: 'error',
    description: 'Duration or aspect not supported by the model',
    check: (ctx) => {
      if (!isPlayingVideo(ctx) || ctx.r.edit) return [];
      const hits: LintHit[] = [];
      const duration = rawStr(ctx, 'tm_duration');
      if (
        duration &&
        ctx.route.durations !== 'source' &&
        !ctx.route.durations.includes(Number(duration))
      ) {
        hits.push({
          message: `${duration} s is not offered; ${ctx.route.model} takes ${ctx.route.durations.join(' or ')} s.`,
          fieldIds: ['tm_duration'],
          fix: `Offer ${ctx.route.durations.join(' or ')}`,
        });
      }
      const aspect = rawStr(ctx, 'out_aspect');
      if (
        aspect &&
        aspect !== 'Match source' &&
        ctx.route.aspects.length > 0 &&
        !ctx.route.aspects.includes(aspect)
      ) {
        hits.push({
          message: `${aspect} is not offered; ${ctx.route.model} takes ${ctx.route.aspects.join(', ')}.`,
          fieldIds: ['out_aspect'],
          fix: `Offer ${ctx.route.aspects.join(', ')}`,
        });
      }
      return hits;
    },
  },
  {
    id: 'L-D02',
    severity: 'warn',
    description: 'Edit with duration or aspect set',
    check: (ctx) => {
      if (!ctx.r.edit) return [];
      const aspect = rawStr(ctx, 'out_aspect');
      const set =
        rawStr(ctx, 'tm_duration') !== undefined ||
        (aspect !== undefined && aspect !== 'Match source');
      return set
        ? [
            {
              message: 'Duration and aspect follow the source clip in an edit.',
              fieldIds: ['tm_duration', 'out_aspect'],
              fix: 'Remove',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-V01',
    severity: 'error',
    description: 'Variant not trained',
    check: (ctx) => {
      const states = ctx.route.variants;
      if (!states) return [];
      const ids = new Set<string>();
      if (ctx.sheet.variantId) ids.add(ctx.sheet.variantId);
      const picked = rawStr(ctx, 'subj_variant');
      if (picked) ids.add(picked);
      for (const ref of refsOf(ctx))
        if (ref.kind === 'variant' && ref.assetId) ids.add(ref.assetId);
      const bad = [...ids].filter((id) => states[id] !== 'ready');
      return bad.length > 0
        ? [
            {
              message: `Variant ${bad.join(', ')} is not trained yet.`,
              fieldIds: ['subj_variant'],
              fix: 'Train / pick another',
            },
          ]
        : [];
    },
  },
  {
    id: 'L-B01',
    severity: 'warn',
    description: 'Product shown with a count other than 1',
    check: (ctx) => {
      const product =
        rawStr(ctx, 'br_product') !== undefined ||
        rawStr(ctx, 'subj_kind') === 'A product';
      if (!product) return [];
      const count = rawNum(ctx, 'subj_count');
      const rules = rawList(ctx, 'br_rules');
      const missingRule =
        ctx.raw.br_rules !== undefined &&
        !rules.includes('Exactly one product in the shot');
      return (count !== undefined && count !== 1) || missingRule
        ? [
            {
              message: 'Models multiply products unless told how many.',
              fieldIds: ['subj_count', 'br_rules'],
              fix: 'State "exactly one"',
            },
          ]
        : [];
    },
  },
];

/** All rules: the 50 of COMPILE-RULES section 7, then the merged research rules (LINT-RULES-MERGED). */
export const LINT_RULES: readonly LintRule[] = [
  ...CORE_LINT_RULES,
  ...MERGED_LINT_RULES,
];

function collectTexts(
  ctx: Pick<LintContext, 'raw' | 'beats' | 'sheet'>
): Array<{ id: string; text: string }> {
  const texts: Array<{ id: string; text: string }> = [];
  for (const def of CATALOG) {
    if (def.kind !== 'text') continue;
    const value = ctx.raw[def.id];
    if (typeof value === 'string' && value.length > 0)
      texts.push({ id: def.id, text: value });
  }
  ctx.beats.forEach((beat) => {
    for (const key of [
      'shotSize',
      'action',
      'camera',
      'sound',
      'endState',
    ] as const) {
      const value = beat[key];
      if (value)
        texts.push({
          id: key === 'action' ? 'beat:action' : `beat:${key}`,
          text: value,
        });
    }
  });
  for (const ref of ctx.sheet.references ?? [])
    if (ref.label) texts.push({ id: `reference:${ref.id}`, text: ref.label });
  return texts;
}

const SEVERITY_ORDER: Readonly<Record<LintSeverity, number>> = {
  error: 0,
  warn: 1,
  info: 2,
};

/** Runs every rule. Findings are ordered error, warn, info, then by rule id, so output is stable. */
export function lint(
  sheet: PromptSheet,
  route?: RouteCapabilities
): LintFinding[] {
  const family = familyOf(sheet);
  const r = resolve(sheet, family);
  const raw = r.raw;
  const resolvedRoute = route ?? routeFor(sheet, family);
  const beatsValue = raw.tm_beats;
  const beats = Array.isArray(beatsValue) ? (beatsValue as Beat[]) : [];
  const compiled = compile(sheet, family);
  const base = {
    sheet,
    r,
    raw,
    route: resolvedRoute,
    compiled,
    family,
    isVideo: VIDEO_FAMILIES.includes(family),
    beats,
  };
  const ctx: LintContext = { ...base, texts: collectTexts(base) };
  const findings: LintFinding[] = [];
  for (const rule of LINT_RULES) {
    for (const hit of rule.check(ctx)) {
      const finding: LintFinding = {
        id: rule.id,
        severity: hit.severity ?? rule.severity,
        message: hit.message,
      };
      if (hit.fieldIds && hit.fieldIds.length > 0)
        finding.fieldIds = hit.fieldIds;
      if (hit.fix) finding.fix = hit.fix;
      findings.push(finding);
    }
  }
  return findings.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** True when any finding is an error (blocks Generate). */
export function hasLintErrors(findings: readonly LintFinding[]): boolean {
  return findings.some((finding) => finding.severity === 'error');
}
