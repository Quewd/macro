/**
 * The merged research rules (LINT-RULES-MERGED.md, ids `DL-nn`) that a sheet or a compiled prompt can
 * check mechanically. They sit beside the 50 rules of COMPILE-RULES section 7 and never replace them.
 * Our own wording; thresholds are facts quoted by the research (single-source ones are marked).
 * Where the research contradicts COMPILE-RULES, the side SPEC-ADDITIONS says has better evidence wins and
 * the rule says so in docs/PROMPT-SHEET.md.
 */
import {
  BANNED_QUALITY_EXTENDED,
  CLOSE_SHOT_SIZES,
  ORBIT_LABEL,
  sizeRank,
} from './catalog';
import {
  type LintContext,
  type LintHit,
  type LintRule,
  rawNum,
  rawStr,
} from './lint-context';
import { CONFLICT_RULES } from './resolve';
import { wordCount } from './text';
import type { Beat } from './types';

/** Spoken words and TTS text may contain anything; they are not prompt prose. */
const SPOKEN_IDS: readonly string[] = ['au_dialogue', 'tts_text'];

function proseTexts(ctx: LintContext): Array<{ id: string; text: string }> {
  return ctx.texts.filter(
    (t) => !SPOKEN_IDS.includes(t.id) && !t.id.startsWith('reference:')
  );
}

function firstProse(
  ctx: LintContext,
  pattern: RegExp
): { id: string; text: string } | undefined {
  return proseTexts(ctx).find((t) => pattern.test(t.text));
}

function isStatic(ctx: LintContext): boolean {
  return (
    rawStr(ctx, 'cam_move') === 'Static, locked-off' ||
    rawStr(ctx, 'cam_match') === 'Locked-off, no movement'
  );
}

function movesNow(ctx: LintContext): boolean {
  const move = rawStr(ctx, 'cam_move');
  return (
    move !== undefined &&
    move !== 'Static, locked-off' &&
    !(rawStr(ctx, 'cam_match') ?? '').startsWith('Match')
  );
}

const RARE_TERMS =
  /\b(rack focus|dolly zoom|bullet time|whip pan|fpv|speed ramp|vignette|tracking shot)\b/i;
const RESULT_WORDS =
  /\b(blur\w*|compress\w*|stretch\w*|shift\w*|reveal\w*|sweep\w*|while|until|frozen|freez\w*|bank\w*|streak\w*|holds?)\b/i;
const NUMERIC_OPTICS = /\b\d+\s?mm\b|\bf\/\d/i;
const OPTICS_EFFECT =
  /\b(shallow|deep|compress\w*|blur\w*|bokeh|perspective|wide|telephoto|soft|sharp)\b/i;
const PARAMS_IN_TEXT =
  /\b\d+\s?(?:s|sec|secs|seconds?)\b|\b(?:16:9|9:16|4:3|3:4|1:1)\b|\b(?:480p|720p|1080p)\b|\b\d+\s?fps\b/i;
const NEGATED_VISIBLE =
  /\bno (blur|blurry|shadows?|glare|reflections?|noise)\b/i;
const HOMOGRAPHS =
  /\b(tearing|shoot|duck|bolt|draw|wave|charge|rock|drop|fire|strike|break|pound|snap)\b/i;
const AGE_TOKENS =
  /\b(child|kid|teen|teenager|young man|young woman|\d{1,2}-year-old)\b/i;
const OVERCLAIMS =
  /\bnative (?:4k|8k|1080p)\b|\b(?:180|300)\s?(?:s|sec|seconds)\s+(?:single|continuous|generation)/i;
const RANGE_REFS = /@Images?\s*\d+\s*(?:to|-|through)\s*\d+/i;
const CONTRADICTIONS: ReadonlyArray<readonly [RegExp, RegExp, string]> = [
  [
    /\bdolly in\b|\bpush[- ]?in\b/i,
    /\bdolly out\b|\bpull[- ]?(?:back|out)\b/i,
    'dolly in and dolly out',
  ],
  [/\bcrane up\b/i, /\bcrane down\b/i, 'crane up and crane down'],
  [/\bzoom in\b/i, /\bzoom out\b/i, 'zoom in and zoom out'],
  [/\bmoving fast\b/i, /\bfrozen\b/i, 'moving fast and frozen'],
];
const CINEMA_BODIES =
  /^(ARRI|RED|Sony Venice|IMAX|Panavision|Phantom|35mm film|Canon C)/;

function whipIn(text: string | undefined): boolean {
  return text !== undefined && /\bwhip/i.test(text);
}

function pairs(beats: readonly Beat[]): Array<[Beat, Beat]> {
  const out: Array<[Beat, Beat]> = [];
  for (let i = 1; i < beats.length; i++)
    out.push([beats[i - 1] as Beat, beats[i] as Beat]);
  return out;
}

function rankOf(beat: Beat): number | undefined {
  return beat.shotSize ? sizeRank(beat.shotSize) : undefined;
}

function decisiveAzimuth(a: Beat, b: Beat): boolean {
  return (
    a.azimuthDeg !== undefined &&
    b.azimuthDeg !== undefined &&
    Math.abs(a.azimuthDeg - b.azimuthDeg) >= 30
  );
}

function hit(message: string, fix?: string, fieldIds?: string[]): LintHit {
  const out: LintHit = { message };
  if (fix) out.fix = fix;
  if (fieldIds) out.fieldIds = fieldIds;
  return out;
}

export const MERGED_LINT_RULES: readonly LintRule[] = [
  {
    id: 'DL-04',
    severity: 'warn',
    description:
      'A block of more than about 150 words (the model follows the first instructions and drops the rest)',
    check: (ctx) => {
      const long = ctx.compiled.sections.filter((s) => wordCount(s.text) > 150);
      return long.length > 0
        ? [
            hit(
              `The ${long[0]?.id ?? ''} block is over 150 words.`,
              'Shorten or split into stages'
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-10',
    severity: 'warn',
    description:
      'Duration, aspect, resolution or frame rate written in the prompt text (they are parameters)',
    check: (ctx) => {
      const found = firstProse(ctx, PARAMS_IN_TEXT);
      return found
        ? [
            hit(
              'Duration, aspect, resolution and frame rate are sent as settings, not prompt words.',
              'Remove from the text',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-21',
    severity: 'warn',
    description:
      'A move without a destination: nothing says what the frame shows when it ends',
    check: (ctx) => {
      if (!movesNow(ctx)) return [];
      const hasEnd =
        rawStr(ctx, 'cam_end') ||
        rawStr(ctx, 'mv_end_size') ||
        ctx.beats.some((b) => b.endState);
      return hasEnd
        ? []
        : [
            hit(
              'A move needs a destination: say what the frame shows when it ends.',
              'Add an end framing',
              ['cam_end', 'mv_end_size']
            ),
          ];
    },
  },
  {
    id: 'DL-22',
    severity: 'warn',
    description:
      'Sequenced moves must be ordered with time windows that do not overlap (never while)',
    check: (ctx) => {
      if (!rawStr(ctx, 'mv_second')) return [];
      const hits: LintHit[] = [];
      if (!rawStr(ctx, 'cam_move'))
        hits.push(
          hit('A second move needs a first move.', 'Pick the first move', [
            'cam_move',
          ])
        );
      const from = rawNum(ctx, 'mv_second_start_s');
      const to = rawNum(ctx, 'mv_second_end_s');
      const firstEnd = rawNum(ctx, 'mv_first_end_s');
      if ((from === undefined) !== (to === undefined))
        hits.push(
          hit(
            'The second move has only one end of its time window.',
            'Give both times',
            ['mv_second_start_s', 'mv_second_end_s']
          )
        );
      if (from !== undefined && firstEnd !== undefined && from < firstEnd) {
        hits.push(
          hit(
            'The second move starts before the first ends; write them in order.',
            'Start the second move after the first',
            ['mv_second_start_s', 'mv_first_end_s']
          )
        );
      }
      return hits;
    },
  },
  {
    id: 'DL-23',
    severity: 'warn',
    description: 'A rare camera term without its visible result',
    check: (ctx) => {
      const found = firstProse(ctx, RARE_TERMS);
      return found && !RESULT_WORDS.test(found.text)
        ? [
            hit(
              'A rare term must say what it does on screen.',
              'Add the visible result',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-24',
    severity: 'info',
    description: 'A numeric lens or aperture value without its visible effect',
    check: (ctx) => {
      const found = firstProse(ctx, NUMERIC_OPTICS);
      return found && !OPTICS_EFFECT.test(found.text)
        ? [
            hit(
              'A lens or aperture number alone is weak; say what it looks like.',
              'Add the visible result',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-25',
    severity: 'info',
    description:
      'Field of view and focal length both set (the field of view wins)',
    check: (ctx) =>
      CONFLICT_RULES.filter(
        (rule) => rule.lintId === 'DL-25' && rule.when(ctx.raw)
      ).map((rule) => hit(rule.message, rule.fix, [rule.drop, 'cam_fov'])),
  },
  {
    id: 'DL-27',
    severity: 'error',
    description: 'A platform built-in move fought with static-camera words',
    check: (ctx) => {
      const move = rawStr(ctx, 'cam_move');
      const native =
        (move !== undefined && ctx.route.nativeMoves.includes(move)) ||
        rawStr(ctx, 'mv_native') === 'Platform built-in';
      const found = firstProse(ctx, /\bstatic camera\b|\blocked[- ]off\b/i);
      return native && found
        ? [
            hit(
              'The platform applies this move itself; do not also write a static camera.',
              'Describe the approach instead',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-28',
    severity: 'warn',
    description: 'A whip pan needs at least 0.8 s or it reads as a hard cut',
    check: (ctx) => {
      const shortBeat = ctx.beats.some(
        (b) => b.t1 - b.t0 < 0.8 && (whipIn(b.camera) || whipIn(b.action))
      );
      const first =
        rawStr(ctx, 'cam_move') === 'Whip pan' &&
        (rawNum(ctx, 'mv_first_end_s') ?? Number.POSITIVE_INFINITY) < 0.8;
      const second =
        rawStr(ctx, 'mv_second') === 'Whip pan' &&
        (rawNum(ctx, 'mv_second_end_s') ?? 0) -
          (rawNum(ctx, 'mv_second_start_s') ?? 0) <
          0.8 &&
        rawNum(ctx, 'mv_second_end_s') !== undefined;
      return shortBeat || first || second
        ? [
            hit(
              'A whip pan needs at least 0.8 s of blur travel.',
              'Give it 0.8 s or use a hard cut',
              ['cam_move']
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-29',
    severity: 'info',
    description: 'A slow move without a distance',
    check: (ctx) => {
      const slow = ['Barely perceptible', 'Very slow', 'Slow'].includes(
        rawStr(ctx, 'cam_speed') ?? ''
      );
      return slow &&
        movesNow(ctx) &&
        rawNum(ctx, 'mv_distance_cm') === undefined &&
        !rawStr(ctx, 'cam_amount')
        ? [
            hit(
              'A slow move is clearer with a distance (for example about 12 cm over the clip).',
              'Add a distance',
              ['mv_distance_cm']
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-30',
    severity: 'warn',
    description: 'The word "fast" instead of a concrete speed',
    check: (ctx) => {
      const found = firstProse(ctx, /\bfast\b/i);
      return found
        ? [
            hit(
              '"Fast" is the word models degrade on most; use a speed or distance.',
              'Use a concrete speed',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-31',
    severity: 'warn',
    description: 'Contradictory moves in one shot',
    check: (ctx) => {
      const blobs = [
        ...proseTexts(ctx).map((t) => t.text),
        ...ctx.beats.flatMap((b) => [b.camera ?? '', b.action ?? '']),
      ];
      for (const blob of blobs) {
        if (/\bthen\b/i.test(blob)) continue;
        for (const [a, b, label] of CONTRADICTIONS) {
          if (a.test(blob) && b.test(blob))
            return [
              hit(
                `The shot asks for ${label} at once.`,
                'Keep one, or sequence them'
              ),
            ];
        }
      }
      return [];
    },
  },
  {
    id: 'DL-32',
    severity: 'info',
    description: 'A zoom without saying it is a lens change',
    check: (ctx) => {
      const found = firstProse(ctx, /\bzoom/i);
      return found &&
        !/lens change|camera does not move|perspective/i.test(found.text)
        ? [
            hit(
              'Say whether it is a zoom (lens change, perspective frozen) or a dolly (the camera moves).',
              'Add the parenthetical',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-33',
    severity: 'warn',
    description: 'An orbit over 60 degrees on a close subject',
    check: (ctx) => {
      const orbit =
        rawStr(ctx, 'cam_move') === ORBIT_LABEL ||
        rawStr(ctx, 'mv_second') === ORBIT_LABEL;
      const arc = rawNum(ctx, 'cam_arc_deg');
      return orbit &&
        arc !== undefined &&
        arc > 60 &&
        CLOSE_SHOT_SIZES.includes(rawStr(ctx, 'cam_size') ?? '')
        ? [
            hit(
              'A wide orbit on a face collapses the geometry; the compiler caps it at 60 degrees.',
              'Use 60 degrees or less',
              ['cam_arc_deg']
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-34',
    severity: 'error',
    description: 'Handheld texture and a locked-off frame in the same shot',
    check: (ctx) => {
      const handheld = ['Micro handheld', 'Handheld drift'].includes(
        rawStr(ctx, 'mv_texture') ?? ''
      );
      return handheld && isStatic(ctx)
        ? [
            hit(
              'A handheld texture and a locked-off camera exclude each other.',
              'Pick one',
              ['mv_texture', 'cam_move']
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-35',
    severity: 'error',
    description: 'A beat shorter than 1 s (the model stops resolving actions)',
    check: (ctx) =>
      ctx.beats.some((b) => b.t1 - b.t0 < 1)
        ? [
            hit(
              'A beat under one second cannot be resolved.',
              'Merge it into its neighbour',
              ['tm_beats']
            ),
          ]
        : [],
  },
  {
    id: 'DL-37',
    severity: 'warn',
    description: 'A timed beat without an end state',
    check: (ctx) =>
      ctx.beats.length >= 2 && ctx.beats.some((b) => !b.endState)
        ? [
            hit(
              'Each beat should end on a visible state the next one starts from.',
              'Add an end state',
              ['tm_beats']
            ),
          ]
        : [],
  },
  {
    id: 'DL-40',
    severity: 'warn',
    description:
      'A cut that does not change the shot size or the azimuth decisively',
    check: (ctx) => {
      for (const [a, b] of pairs(ctx.beats)) {
        const ra = rankOf(a);
        const rb = rankOf(b);
        if (
          ra !== undefined &&
          rb !== undefined &&
          ra === rb &&
          !decisiveAzimuth(a, b)
        ) {
          return [
            hit(
              'A cut should change the shot size by a step or the angle by at least 30 degrees.',
              'Change the size or the azimuth',
              ['tm_beats']
            ),
          ];
        }
      }
      return [];
    },
  },
  {
    id: 'DL-40b',
    severity: 'warn',
    description: 'Three consecutive cuts with the same size and move',
    check: (ctx) => {
      for (let i = 2; i < ctx.beats.length; i++) {
        const trio = [
          ctx.beats[i - 2],
          ctx.beats[i - 1],
          ctx.beats[i],
        ] as Beat[];
        const ranks = trio.map(rankOf);
        const moves = trio.map((b) => (b.camera ?? '').trim().toLowerCase());
        if (
          ranks[0] !== undefined &&
          ranks.every((r) => r === ranks[0]) &&
          moves.every((m) => m === moves[0])
        ) {
          return [
            hit(
              'Three shots in a row with the same size and move read as one shot repeated.',
              'Change one of them',
              ['tm_beats']
            ),
          ];
        }
      }
      return [];
    },
  },
  {
    id: 'DL-40c',
    severity: 'warn',
    description: 'More than two close-ups in a row on the same axis',
    check: (ctx) => {
      let run = 0;
      let axis: number | undefined;
      for (const beat of ctx.beats) {
        const rank = rankOf(beat);
        if (
          rank !== undefined &&
          rank >= 6 &&
          (run === 0 || beat.azimuthDeg === axis)
        ) {
          axis = run === 0 ? beat.azimuthDeg : axis;
          run += 1;
          if (run > 2)
            return [
              hit(
                'A third close-up on the same axis breaks the rhythm; change the axis.',
                'Change the azimuth',
                ['tm_beats']
              ),
            ];
        } else {
          run = rank !== undefined && rank >= 6 ? 1 : 0;
          axis = beat.azimuthDeg;
        }
      }
      return [];
    },
  },
  {
    id: 'DL-41',
    severity: 'warn',
    description: 'The camera crosses the action line while the axis is locked',
    check: (ctx) => {
      if (ctx.raw.cam_axis_lock !== true) return [];
      const crossed = pairs(ctx.beats).some(
        ([a, b]) =>
          a.side !== undefined && b.side !== undefined && a.side !== b.side
      );
      return crossed
        ? [
            hit(
              'The axis is locked but a cut puts the camera on the other side.',
              'Keep one side',
              ['cam_axis_lock', 'tm_beats']
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-43',
    severity: 'warn',
    description: 'Time-lapse and slow motion in one beat',
    check: (ctx) => {
      const both = ctx.beats.some((b) => {
        const text = `${b.action ?? ''} ${b.camera ?? ''}`;
        return (
          /slow[- ]motion/i.test(text) &&
          /time[- ]?lapse|hyperlapse/i.test(text)
        );
      });
      return both
        ? [
            hit(
              'One temporal treatment per beat.',
              'Pick slow motion or time-lapse',
              ['tm_beats']
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-65',
    severity: 'error',
    description: 'A range of references in one sentence (@Images 1 to 4)',
    check: (ctx) => {
      const found = firstProse(ctx, RANGE_REFS);
      return found
        ? [
            hit(
              'One reference defines one thing; write one line per reference.',
              'One line per reference',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-100',
    severity: 'warn',
    description: 'A ban on a visible defect (negating it injects it)',
    check: (ctx) => {
      const found = firstProse(ctx, NEGATED_VISIBLE);
      return found
        ? [
            hit(
              'Say the positive state ("sharp, in focus") instead of banning the defect.',
              'Use the positive twin',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-103',
    severity: 'warn',
    description:
      'Quality tokens that add nothing (kept a warning: no source measured an effect)',
    check: (ctx) => {
      const found = proseTexts(ctx).find((t) =>
        BANNED_QUALITY_EXTENDED.some((pattern) => pattern.test(t.text))
      );
      return found
        ? [
            hit(
              'Quality words do nothing on video models; name a camera, film or light instead.',
              'Use camera or light words',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-112',
    severity: 'warn',
    description: 'Handheld UGC realism with a cinematic camera or look',
    check: (ctx) => {
      if (ctx.raw.st_ugc !== true) return [];
      const body = rawStr(ctx, 'cam_body') ?? '';
      const look = rawStr(ctx, 'st_look') ?? '';
      return CINEMA_BODIES.test(body) ||
        look === 'Cinematic film' ||
        look === 'Commercial polish'
        ? [
            hit(
              'A phone-style raw look and a cinema camera or polished look land in plastic territory.',
              'Drop one of them',
              ['st_ugc', 'cam_body', 'st_look']
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-114',
    severity: 'info',
    description: 'A word that reads two ways (shoot, duck, wave, fire...)',
    check: (ctx) => {
      const found = firstProse(ctx, HOMOGRAPHS);
      return found
        ? [
            hit(
              'This word can be read two ways by a filter; rewrite it.',
              'Use a concrete verb',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-115',
    severity: 'info',
    description:
      'Age words that models and filters treat differently (child, teen, 19-year-old)',
    check: (ctx) => {
      const found = firstProse(ctx, AGE_TOKENS);
      return found
        ? [
            hit(
              'Describe by role, clothing and action; exact ages can be refused.',
              'Describe by role and clothing',
              [found.id]
            ),
          ]
        : [];
    },
  },
  {
    id: 'DL-119',
    severity: 'warn',
    description:
      'A capability the route does not have (native 4K, a 180 s single generation)',
    check: (ctx) => {
      const found = firstProse(ctx, OVERCLAIMS);
      return found
        ? [
            hit(
              'The prompt claims a capability the route does not have.',
              'Remove the claim',
              [found.id]
            ),
          ]
        : [];
    },
  },
];
