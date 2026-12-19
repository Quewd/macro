/**
 * The section builders shared by every model family (COMPILE-RULES sections 3 to 6). Each builder
 * reads the resolved sheet and returns one line of the prompt, or undefined when the sheet has
 * nothing for it. They record which fields they used so the budget step can drop fields in order.
 */
import {
  CLOSE_ORBIT_MAX_DEG,
  CLOSE_SHOT_SIZES,
  DOLLY_CLAUSE,
  DOLLY_MOVES,
  MOVE_TARGET_PREPOSITION,
  moveInfo,
  ORBIT_LABEL,
  phraseFor,
  RARE_MOVE_RESULT,
  ROLE_DEFAULT_DO_NOT,
  renderField,
  STATIC_MOVE_LABEL,
  ZOOM_CLAUSE,
  ZOOM_MOVES,
} from './catalog';
import type { ResolvedReference, ResolvedSheet } from './resolve';
import { moveDelivery } from './routes';
import {
  andList,
  asText,
  capFirst,
  closeSentence,
  flattenCommas,
  orList,
  sanitize,
  spellNumber,
} from './text';
import type {
  Beat,
  DoNotInheritElement,
  FieldId,
  FieldValue,
  ReferenceRole,
} from './types';

export type SectionId =
  | 'critical'
  | 'edit'
  | 'frames'
  | 'inputs'
  | 'roles'
  | 'scene'
  | 'subject'
  | 'setting'
  | 'camera'
  | 'lock'
  | 'light'
  | 'look'
  | 'beats'
  | 'hook'
  | 'audio'
  | 'keep'
  | 'details'
  | 'constraints'
  | 'speech'
  | 'avoid'
  | 'body';

export interface CompiledSection {
  id: SectionId;
  text: string;
  /** Sheet fields that contributed words to this section. */
  fields: FieldId[];
}

export interface DroppedEntry {
  /** A field id, a section id, or `ct_avoid:<item>` for a ban that was left out. */
  id: string;
  reason: 'budget' | 'conflict' | 'limit' | 'cap';
}

export interface Ctx {
  r: ResolvedSheet;
  skip: ReadonlySet<FieldId>;
  /** Capital letters for the one camera move (Seedance); Kling and others write it in lower case. */
  caps: boolean;
  used: Set<FieldId>;
  dropped: DroppedEntry[];
  /** Fields an earlier section already spoke for (for example the dialogue in an edit sentence). */
  consumed: Set<FieldId>;
}

export function newCtx(
  r: ResolvedSheet,
  skip: ReadonlySet<FieldId>,
  caps: boolean
): Ctx {
  return { r, skip, caps, used: new Set(), dropped: [], consumed: new Set() };
}

export function val(ctx: Ctx, id: FieldId): FieldValue | undefined {
  if (ctx.skip.has(id) || ctx.consumed.has(id)) return undefined;
  return ctx.r.fields[id];
}

export function str(ctx: Ctx, id: FieldId): string | undefined {
  const v = val(ctx, id);
  return typeof v === 'string' ? v : undefined;
}

export function list(ctx: Ctx, id: FieldId): string[] {
  const v = val(ctx, id);
  return Array.isArray(v) ? (v as string[]) : [];
}

export function say(ctx: Ctx, id: FieldId): string {
  const v = val(ctx, id);
  if (v === undefined) return '';
  ctx.used.add(id);
  return renderField(id, v);
}

export function sayAll(ctx: Ctx, ids: readonly FieldId[]): string[] {
  return ids.map((id) => say(ctx, id)).filter((s) => s.length > 0);
}

/** Option phrase without the field template (for sentences the builder shapes itself). */
export function bare(ctx: Ctx, id: FieldId): string {
  const v = val(ctx, id);
  if (typeof v !== 'string') return '';
  ctx.used.add(id);
  return phraseFor(id, v);
}

export function section(
  ctx: Ctx,
  id: SectionId,
  build: () => string | undefined
): CompiledSection | undefined {
  ctx.used.clear();
  const text = build();
  if (text === undefined || text.trim().length === 0) return undefined;
  return { id, text, fields: [...ctx.used] };
}

export function subjectName(ctx: Ctx): string {
  return asText(ctx.r.fields.subj_name, 'the presenter');
}

export function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

// ---------- critical rule ----------

export function criticalSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'critical', () => {
    const text = str(ctx, 'ct_critical');
    if (!text) return undefined;
    ctx.used.add('ct_critical');
    return closeSentence(sanitize(text));
  });
}

// ---------- reference role lines ----------

const DO_NOT_LABEL: Readonly<Record<string, string>> = {
  place: 'background',
  motion: 'pose',
  age_build: 'age and build',
  colour_grade: 'colour grade',
  lens_feel: 'lens feel',
  camera_path: 'camera path',
  camera_angle: 'camera angle',
  mouth_timing: 'mouth timing',
  voice_timbre: 'voice timbre',
  brand_marks: 'brand marks',
};

function doNotLabels(elements: readonly DoNotInheritElement[]): string[] {
  return elements.map(
    (element) => DO_NOT_LABEL[element] ?? element.replace(/_/g, ' ')
  );
}

/** What one reference line needs: the tag it is named by, its role, and the subject's name. */
export interface RoleSentenceInput {
  /** How the line names the reference: `@Image1`, or plain words such as "The motion video". */
  tag: string;
  role: ReferenceRole;
  kind?: string;
  /** The subject's name; "the presenter" when omitted. */
  name?: string;
  /** True in the edit recipes (the identity line reads "confirms identity only"). */
  edit?: boolean;
  /** The elements this reference must not supply; the role's defaults when omitted. */
  doNotInherit?: readonly DoNotInheritElement[];
}

/**
 * One reference's role sentence: exactly one role plus its exclusion list (lint L-R01 and L-R02).
 * The compiler's `rolesSection` writes its lines through this, and the Video tool uses it for the
 * references a person attaches, so the wording lives in one place. Undefined for the roles the
 * frames and edit lines speak for.
 */
export function referenceRoleSentence(
  input: RoleSentenceInput
): string | undefined {
  const { tag, edit } = input;
  const name = input.name ?? 'the presenter';
  const explicit =
    input.doNotInherit && input.doNotInherit.length > 0
      ? input.doNotInherit
      : undefined;
  const doNot = explicit ?? ROLE_DEFAULT_DO_NOT[input.role] ?? [];
  const refuse =
    doNot.length > 0 ? ` Do not use its ${orList(doNotLabels(doNot))}.` : '';

  switch (input.role) {
    case 'identity':
      if (edit) {
        return `${tag} confirms identity only${doNot.length > 0 ? `; do not take its ${orList(doNotLabels(doNot))}` : ''}.`;
      }
      return input.kind === 'variant'
        ? `${tag} is ${possessive(name)} Variant and defines the face, hair and build only.${refuse}`
        : `${tag} defines ${possessive(name)} face, hair and build only.${refuse}`;
    case 'wardrobe':
      return `${tag} defines the clothing only.${refuse}`;
    case 'product':
      return `${tag} defines the product's structure, material and colour only.${refuse}`;
    case 'scene':
      return `${tag} defines the environment, layout and light only.${explicit ? refuse : ' Do not use the people in it.'}`;
    case 'style':
      return `${tag} defines the visual style only.${refuse}`;
    case 'composition':
      return `${tag} sets the framing and composition only.${refuse}`;
    case 'camera_motion':
      return `${tag} defines the camera movement, parallax and timing only.${explicit ? refuse : ' Do not use its subject or scene.'}`;
    case 'performance':
      return `${tag} supplies the gestures and delivery only.${refuse}`;
    case 'pacing':
      return `${tag} sets the rhythm and cut speed only.`;
    case 'continuation':
      return `Continue ${tag} forward; do not replay it.`;
    case 'voice':
      return `${tag} supplies voice identity only: timbre and accent.${refuse}`;
    case 'dialogue_timing':
      return edit
        ? `${tag} is the authority for mouth articulation and lip timing; the source video is the authority for everything else.`
        : `${tag} is the authority for the words and lip timing.`;
    case 'music':
      return `${tag} sets the music rhythm and mood only.${refuse}`;
    case 'ambience':
      return `${tag} supplies the room tone only.${refuse}`;
    case 'storyboard':
      return `${tag} sets the shot order and rough framing only; ignore its grid lines, labels and placeholder figures.`;
    case 'clay_blockout':
      return `${tag} defines the space, motion paths, camera and timing only.${refuse}`;
    default:
      // first_frame, last_frame and edit_master are spoken for by the frames and edit lines.
      return undefined;
  }
}

function roleLine(ref: ResolvedReference, ctx: Ctx): string | undefined {
  return referenceRoleSentence({
    tag: ref.tag,
    role: ref.role,
    kind: ref.kind,
    name: subjectName(ctx),
    edit: ctx.r.edit,
    doNotInherit: ref.doNotInherit,
  });
}

export function rolesSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'roles', () => {
    const lines = ctx.r.references
      .map((ref) => roleLine(ref, ctx))
      .filter((line): line is string => line !== undefined);
    return lines.length > 0 ? lines.join('\n') : undefined;
  });
}

export function hasRole(
  ctx: Ctx,
  role: string,
  kind?: string
): ResolvedReference | undefined {
  return ctx.r.references.find(
    (ref) => ref.role === role && (kind === undefined || ref.kind === kind)
  );
}

// ---------- subject and action ----------

const SUBJECT_ITEM_IDS: readonly FieldId[] = [
  'subj_blocking',
  'act_gestures',
  'act_gest_level',
  'act_hands_vis',
  'act_head',
  'act_expr',
  'act_eye',
  'act_energy',
  'act_motion',
  'act_pace',
  'act_blink',
  'act_interact',
  'act_main',
  'act_start',
  'act_end',
  'subj_desc',
  'subj_age',
  'subj_hair',
  'subj_facial',
  'subj_skin',
  'subj_top',
  'subj_sleeve',
  'subj_outer',
  'subj_head',
  'subj_eyewear',
  'subj_jewel',
  'subj_prop',
  'subj_makeup',
];

function arcWords(ctx: Ctx): string {
  const arc = str(ctx, 'act_arc');
  if (!arc) return '';
  ctx.used.add('act_arc');
  if (arc === 'Builds') return phraseFor('act_arc', arc);
  if (arc === 'Turns from one to another') {
    const from = str(ctx, 'act_arc_from');
    const to = str(ctx, 'act_arc_to');
    if (from) ctx.used.add('act_arc_from');
    if (to) ctx.used.add('act_arc_to');
    if (from && to)
      return `the feeling turns from ${phraseFor('act_arc_from', from)} to ${phraseFor('act_arc_to', to)}`;
    if (to) return `the feeling turns to ${phraseFor('act_arc_to', to)}`;
  }
  return '';
}

export interface SubjectParts {
  name: string;
  actType: string;
  items: string[];
}

/** The pieces of the subject sentence, in COMPILE-RULES order (rule 3). */
export function subjectParts(ctx: Ctx): SubjectParts {
  const name = subjectName(ctx);
  const actType = bare(ctx, 'act_type');
  const items: string[] = [];
  const count = val(ctx, 'subj_count');
  for (const id of SUBJECT_ITEM_IDS) {
    const text = say(ctx, id);
    if (text) items.push(text);
    if (id === 'act_expr') {
      const arc = arcWords(ctx);
      if (arc) items.push(arc);
    }
    if (id === 'act_end' && typeof count === 'number' && count > 1)
      items.push(say(ctx, 'subj_count'));
  }
  const product = str(ctx, 'br_product');
  if (product) {
    ctx.used.add('br_product');
    items.push(`the product is ${sanitize(product)}`);
  }
  return { name, actType, items };
}

export function subjectSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'subject', () => {
    const { name, actType, items } = subjectParts(ctx);
    const head = actType ? `${capFirst(name)} is ${actType}` : capFirst(name);
    const tail = items.length > 0 ? `, ${items.join(', ')}` : '';
    return `${head}${tail}.`;
  });
}

// ---------- setting ----------

const SETTING_IDS: readonly FieldId[] = [
  'env_type',
  'env_dress',
  'env_busy',
  'env_screens',
  'env_desc',
  'env_atmos',
  'env_people',
  'env_era',
];

export function settingParts(ctx: Ctx): string[] {
  return sayAll(ctx, SETTING_IDS);
}

export function settingSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'setting', () => {
    const parts = settingParts(ctx);
    return parts.length > 0 ? `${capFirst(parts.join(', '))}.` : undefined;
  });
}

// ---------- camera ----------

const FRAMING_IDS: readonly FieldId[] = [
  'cam_size',
  'cam_angle',
  'cam_height',
  'cam_height_cm',
  'cam_azimuth',
  'cam_azimuth_deg',
  'cam_side',
  'cam_distance',
  'cam_comp',
  'pst_safe',
];

const OPTICS_IDS: readonly FieldId[] = [
  'cam_body',
  'cam_format',
  'cam_lens',
  'cam_focal',
  'cam_fov',
  'cam_fov_lock',
  'cam_aperture',
  'cam_dof',
  'cam_focus',
  'cam_shutter',
  'cam_nd',
  'cam_filter',
  'cam_pol',
  'cam_artifacts',
  'cam_lens_family_lock',
  'cam_defect_pack',
];

export function staticPhrase(caps: boolean): string {
  return caps
    ? 'a LOCKED-OFF static camera, no movement'
    : 'a locked-off static camera, no movement';
}

const PHONE_BODIES: readonly string[] = [
  'iPhone (UGC phone video, deep focus)',
  'Phone front camera selfie',
  'Webcam / laptop camera (flat, low resolution)',
];

/** Direction label (cam_dir option) to words. */
function directionWords(label: string | undefined): string {
  return label ? phraseFor('cam_dir', label) : '';
}

/** The sweep of an orbit, clamped for close subjects (CR-D-07). */
function orbitArc(ctx: Ctx, label: string): string {
  const arc = val(ctx, 'cam_arc_deg');
  if (typeof arc !== 'number') return '';
  ctx.used.add('cam_arc_deg');
  const size = str(ctx, 'cam_size') ?? '';
  if (
    label === ORBIT_LABEL &&
    arc > CLOSE_ORBIT_MAX_DEG &&
    CLOSE_SHOT_SIZES.includes(size)
  ) {
    ctx.dropped.push({ id: 'cam_arc_deg', reason: 'conflict' });
    return renderField('cam_arc_deg', CLOSE_ORBIT_MAX_DEG);
  }
  return renderField('cam_arc_deg', arc);
}

function shortSize(ctx: Ctx, id: FieldId): string {
  const label = str(ctx, id);
  if (!label) return '';
  ctx.used.add(id);
  return phraseFor(id, label);
}

/**
 * One move: technique + target + start + direction + end (+ speed word), CR-D-01 (maker's formula).
 * `second` is the later move of a sequenced pair: it has no speed word or start/end framing of its own.
 */
function describeMove(
  ctx: Ctx,
  label: string,
  options: { second?: boolean; withDirectionAlways?: boolean; window?: string }
): string | undefined {
  const info = moveInfo(label);
  if (!info) return undefined;
  const dirLabel = options.second
    ? str(ctx, 'mv_second_dir')
    : str(ctx, 'cam_dir');
  if (options.second && dirLabel) ctx.used.add('mv_second_dir');
  const speed = options.second ? '' : bare(ctx, 'cam_speed');
  const dir =
    options.withDirectionAlways || !info.impliesDirection
      ? options.second
        ? directionWords(dirLabel)
        : bare(ctx, 'cam_dir')
      : '';
  const target = options.second ? undefined : str(ctx, 'mv_target');
  if (target) ctx.used.add('mv_target');
  const preposition = MOVE_TARGET_PREPOSITION[label] ?? 'on';
  const lead = [
    speed,
    ctx.caps ? info.caps : info.plain,
    dir,
    target ? `${preposition} ${sanitize(target)}` : '',
  ]
    .filter((part) => part.length > 0)
    .join(' ');
  const clauses: string[] = [];
  if (ZOOM_MOVES.includes(label)) clauses.push(ZOOM_CLAUSE);
  else if (DOLLY_MOVES.includes(label)) clauses.push(DOLLY_CLAUSE);
  const rare = RARE_MOVE_RESULT[label];
  if (rare) clauses.push(rare);
  if (label === ORBIT_LABEL) clauses.push('at constant angular speed');
  if (options.second)
    return [`${lead}${options.window ?? ''}`, ...clauses].join(', ');
  const distance = say(ctx, 'mv_distance_cm');
  const kmh = say(ctx, 'mv_speed_kmh');
  const extras = [
    ...clauses,
    bare(ctx, 'cam_ease'),
    say(ctx, 'cam_amount'),
    orbitArc(ctx, label),
    distance,
    kmh,
    say(ctx, 'mv_texture'),
  ].filter((part) => part.length > 0);
  return extras.length > 0 ? `${lead}, ${extras.join(', ')}` : lead;
}

function nativeEffect(ctx: Ctx): string | undefined {
  const start = str(ctx, 'cam_start') ?? shortSize(ctx, 'mv_start_size');
  const end = str(ctx, 'cam_end') ?? shortSize(ctx, 'mv_end_size');
  if (str(ctx, 'cam_start')) ctx.used.add('cam_start');
  if (str(ctx, 'cam_end')) ctx.used.add('cam_end');
  if (start && end)
    return `the frame moves from ${sanitize(start)} to ${sanitize(end)}`;
  if (end) return `the frame ends on ${sanitize(end)}`;
  return undefined;
}

/** The one move (or a sequenced pair), or undefined when none is set. */
export function moveWords(
  ctx: Ctx,
  options: { withDirectionAlways?: boolean } = {}
): string | undefined {
  const label = str(ctx, 'cam_move');
  if (!label) return undefined;
  ctx.used.add('cam_move');
  if (label === STATIC_MOVE_LABEL) return staticPhrase(ctx.caps);
  if (!moveInfo(label)) return undefined;
  const override = str(ctx, 'mv_native');
  if (override) ctx.used.add('mv_native');
  if (moveDelivery(label, ctx.r.route, override) === 'native')
    return nativeEffect(ctx);
  let text = describeMove(ctx, label, options) ?? '';
  const second = str(ctx, 'mv_second');
  const firstEnd = val(ctx, 'mv_first_end_s');
  if (typeof firstEnd === 'number') {
    ctx.used.add('mv_first_end_s');
    text += ` for 0-${firstEnd} s`;
  }
  const startText = str(ctx, 'cam_start') ?? shortSize(ctx, 'mv_start_size');
  const endText = str(ctx, 'cam_end') ?? shortSize(ctx, 'mv_end_size');
  if (str(ctx, 'cam_start')) ctx.used.add('cam_start');
  if (str(ctx, 'cam_end')) ctx.used.add('cam_end');
  if (startText && endText)
    text += `: initially ${sanitize(startText)}; progressively moving until ${sanitize(endText)}`;
  else if (startText) text += `: initially ${sanitize(startText)}`;
  else if (endText) text += `, ending on ${sanitize(endText)}`;
  if (second) {
    ctx.used.add('mv_second');
    const from = val(ctx, 'mv_second_start_s');
    const to = val(ctx, 'mv_second_end_s');
    if (typeof from === 'number') ctx.used.add('mv_second_start_s');
    if (typeof to === 'number') ctx.used.add('mv_second_end_s');
    const window =
      typeof from === 'number' && typeof to === 'number'
        ? ` from ${from}-${to} s`
        : '';
    const secondText =
      describeMove(ctx, second, { second: true, window }) ?? '';
    const hold = say(ctx, 'mv_hold');
    text += `; ${hold ? `${hold}, ` : ''}then ${secondText}`;
  }
  const shake = say(ctx, 'cam_shake');
  if (shake) text += `, ${shake}`;
  return text;
}

function cameraMoveSegment(ctx: Ctx): string | undefined {
  const match = str(ctx, 'cam_match');
  if (match) ctx.used.add('cam_match');
  if (match === 'Locked-off, no movement') return staticPhrase(ctx.caps);
  const video = hasRole(ctx, 'camera_motion', 'video');
  if (match === "Match the reference video's camera exactly" && video) {
    return `follow the camera path, speed and parallax of ${video.tag} exactly`;
  }
  const own = moveWords(ctx);
  if (match === 'Same move, different framing' && video) {
    return `the same camera move as ${video.tag}, with the framing set here${own ? `; ${own}` : ''}`;
  }
  if (match === 'Use the reference only for timing' && video) {
    return `timing of the camera move follows ${video.tag}${own ? `; ${own}` : ''}`;
  }
  return own;
}

export function cameraSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'camera', () => {
    const framing = sayAll(ctx, FRAMING_IDS);
    const optics = sayAll(ctx, OPTICS_IDS);
    const support = say(ctx, 'cam_support');
    const move = cameraMoveSegment(ctx);
    const cause = [say(ctx, 'cam_cause'), say(ctx, 'cam_motive')].filter(
      (s) => s.length > 0
    );
    const hiddenSaid = say(ctx, 'cam_hidden');
    const phoneLook =
      PHONE_BODIES.includes(str(ctx, 'cam_body') ?? '') ||
      str(ctx, 'cam_support') === 'Selfie arm' ||
      ctx.r.raw.st_ugc === true;
    // CR-D-15: a phone or POV look says the camera is never visible, unless the sheet already decided.
    const hiddenAuto =
      !hiddenSaid && ctx.r.raw.cam_hidden === undefined && phoneLook
        ? renderField('cam_hidden', true)
        : '';
    const cuts = [say(ctx, 'cam_cuts'), hiddenSaid || hiddenAuto].filter(
      (s) => s.length > 0
    );
    const segments = [
      framing.join(', '),
      optics.join(', '),
      support,
      move ?? '',
      cause.join(', '),
      cuts.join('; '),
    ].filter((s) => s.length > 0);
    return segments.length > 0 ? `Camera: ${segments.join('; ')}.` : undefined;
  });
}

export const CAMERA_ONLY_LOCK =
  'Exact original presenter, hair, face, outfit, room, and action. Preserve head and eye direction, mouth articulation and original speech timing, hands and gestures frame by frame. One continuous physically plausible camera move from first to last frame, no cuts, no added text, no audio generation.';

// ---------- light ----------

const LIGHT_IDS: readonly FieldId[] = [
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
  'lt_kelvin',
  'lt_tint',
  'lt_level',
  'lt_ratio',
  'lt_stops',
  'lt_highlights',
  'lt_shadows',
  'lt_practicals',
  'lt_keep',
];

export function lightParts(ctx: Ctx): string[] {
  return sayAll(ctx, LIGHT_IDS);
}

export function lightSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'light', () => {
    const parts = lightParts(ctx);
    return parts.length > 0 ? `Light: ${parts.join(', ')}.` : undefined;
  });
}

const TIME_AT: Readonly<Record<string, string>> = {
  'Pre-dawn': 'before dawn',
  Sunrise: 'at sunrise',
  Morning: 'in the morning',
  Midday: 'at midday',
  Afternoon: 'in the afternoon',
  'Golden hour': 'at golden hour',
  Sunset: 'at sunset',
  'Blue hour': 'at blue hour',
  Dusk: 'at dusk',
  Night: 'at night',
  'Late night, only lamps': 'late at night, lit only by lamps',
};

/** The light as one clause for an image edit: `soft window daylight from camera left at golden hour, warm about 3200 K, gentle fill`. */
export function lightClause(ctx: Ctx): string {
  const quality = bare(ctx, 'lt_quality');
  const adjective = quality.split(/[ ,]/)[0] ?? '';
  const sources = list(ctx, 'lt_source').map((label) =>
    phraseFor('lt_source', label)
  );
  if (sources.length > 0) ctx.used.add('lt_source');
  const source = [adjective, andList(sources)]
    .filter((s) => s.length > 0)
    .join(' ');
  const time = str(ctx, 'lt_time');
  if (time) ctx.used.add('lt_time');
  const lead = [source, bare(ctx, 'lt_dir'), time ? (TIME_AT[time] ?? '') : '']
    .filter((s) => s.length > 0)
    .join(' ');
  const tail = [
    bare(ctx, 'lt_kelvin'),
    bare(ctx, 'lt_tint'),
    bare(ctx, 'lt_fill'),
    bare(ctx, 'lt_stops'),
  ].filter((s) => s.length > 0);
  return [lead, ...tail].filter((s) => s.length > 0).join(', ');
}

// ---------- look ----------

const REAL_LUT_LABEL = 'Real LUT applied afterwards (exact)';

/** Grade and palette words reach the prompt only when the grade is prompted or both (COMPILE-RULES section 3, line 7). */
export function gradeInPrompt(ctx: Ctx): boolean {
  const where = ctx.r.raw.pst_grade_where;
  if (typeof where === 'string') return where !== REAL_LUT_LABEL;
  const lut = ctx.r.raw.pst_lut;
  return !(typeof lut === 'string' && lut !== 'None');
}

export function gradeWords(ctx: Ctx): string[] {
  const out: string[] = [];
  const lut = str(ctx, 'col_lut');
  if (lut) {
    ctx.used.add('col_lut');
    const strength = bare(ctx, 'col_lut_strength');
    const phrase = phraseFor('col_lut', lut);
    const named = /look$/.test(phrase) ? phrase : `${phrase} colour grade`;
    out.push(strength ? `${strength} ${named}` : named);
  }
  if (str(ctx, 'col_workflow') === 'Flat / log-style (grade later)') {
    ctx.used.add('col_workflow');
    out.push('flat, low-contrast log-style colour');
  }
  out.push(
    ...sayAll(ctx, ['col_sat', 'col_contrast', 'col_palette', 'col_skin'])
  );
  return out;
}

export function lookSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'look', () => {
    const parts = sayAll(ctx, [
      'st_look',
      'st_genre',
      'st_stock',
      'st_real',
      'st_ugc',
      'st_text',
    ]);
    if (gradeInPrompt(ctx)) parts.push(...gradeWords(ctx));
    else if (
      typeof ctx.r.raw.pst_lut === 'string' &&
      ctx.r.raw.pst_lut !== 'None'
    )
      parts.push('natural neutral colour');
    parts.push(...sayAll(ctx, ['pst_halation', 'pst_sharp']));
    return parts.length > 0 ? `Look: ${parts.join(', ')}.` : undefined;
  });
}

// ---------- hook, timing, beats ----------

export function hookSection(
  ctx: Ctx,
  options: { speedConsumed?: boolean } = {}
): CompiledSection | undefined {
  return section(ctx, 'hook', () => {
    const parts = sayAll(ctx, [
      'tm_hook',
      'tm_start',
      'tm_end',
      'tm_join',
      'loop_close',
    ]);
    if (!options.speedConsumed) {
      const speed = say(ctx, 'pst_speed');
      if (speed) parts.push(speed);
    }
    return parts.length > 0 ? `${capFirst(parts.join(', '))}.` : undefined;
  });
}

export function beatsOf(ctx: Ctx): Beat[] {
  const v = val(ctx, 'tm_beats');
  return Array.isArray(v) ? (v as Beat[]) : [];
}

export function beatsSection(
  ctx: Ctx,
  style: 'seedance' | 'kling'
): CompiledSection | undefined {
  return section(ctx, 'beats', () => {
    const beats = beatsOf(ctx);
    if (beats.length === 0) return undefined;
    ctx.used.add('tm_beats');
    const lines = beats.map((beat, index) => {
      const size = beat.shotSize ? sanitize(beat.shotSize) : '';
      const bits = [
        beat.action ? closeSentence(sanitize(beat.action)) : '',
        beat.camera ? `Camera: ${closeSentence(sanitize(beat.camera))}` : '',
        beat.sound ? `Sound: ${closeSentence(sanitize(beat.sound))}` : '',
        beat.endState
          ? `End state: ${closeSentence(sanitize(beat.endState))}`
          : '',
      ].filter((s) => s.length > 0);
      if (style === 'kling') {
        return `[Shot ${index + 1}${size ? `: ${size}` : ''}] (${beat.t1 - beat.t0} s) ${bits.join(' ')}`.trim();
      }
      return `${beat.t0}-${beat.t1} s${size ? ` [${size}]` : ''}: ${bits.join(' ')}`.trim();
    });
    if (beats.length >= 2) {
      const axis = say(ctx, 'cam_axis_lock');
      if (axis) lines.push(`${capFirst(axis)}.`);
    }
    return lines.join('\n');
  });
}

// ---------- audio ----------

export const VOICE_OVER_LABEL = 'Voice-over, mouth closed';

export function audioSection(
  ctx: Ctx,
  style: 'seedance' | 'kling' = 'seedance'
): CompiledSection | undefined {
  return section(ctx, 'audio', () => {
    const mode = str(ctx, 'au_mode');
    if (mode) ctx.used.add('au_mode');
    if (mode?.startsWith('Silent')) return 'Silent, no generated audio.';
    const ambient = [
      say(ctx, 'au_ambient'),
      say(ctx, 'au_room'),
      say(ctx, 'au_mic'),
    ].filter((s) => s.length > 0);
    const words = str(ctx, 'au_dialogue');
    const lip = str(ctx, 'au_lip');
    if (lip) ctx.used.add('au_lip');
    const voiceOver = lip === VOICE_OVER_LABEL;
    const sentences: string[] = [];
    if (words) {
      ctx.used.add('au_dialogue');
      const language = str(ctx, 'au_lang');
      if (language) ctx.used.add('au_lang');
      const meta = [
        language ? `in ${phraseFor('au_lang', language)}` : '',
        say(ctx, 'au_accent'),
        say(ctx, 'au_gender'),
        say(ctx, 'au_timbre'),
        say(ctx, 'au_delivery'),
        say(ctx, 'au_pace'),
      ].filter((s) => s.length > 0);
      const speaker = capFirst(
        asText(val(ctx, 'au_speaker'), subjectName(ctx))
      );
      // Kling: speaker, delivery and line together (`Presenter (calm): "..."`), COMPILE-RULES section 4.
      const verb =
        style === 'kling'
          ? speaker
          : voiceOver
            ? `${speaker} speaks as a voice-over`
            : `${speaker} says`;
      sentences.push(
        `${verb}${meta.length > 0 ? ` (${meta.join(', ')})` : ''}: "${sanitize(words)}"`
      );
    }
    if (voiceOver) sentences.push('Nobody speaks on camera; mouths closed.');
    const ambientText = ambient.length > 0 ? `${ambient.join(', ')}.` : '';
    const body = [ambientText, ...sentences]
      .filter((s) => s.length > 0)
      .join(' ');
    return body.length > 0 ? `Audio: ${body}` : undefined;
  });
}

// ---------- keep list and avoid tail ----------

export function keepPhrases(ctx: Ctx): string[] {
  const labels = list(ctx, 'ct_keep');
  if (labels.length > 0) ctx.used.add('ct_keep');
  const rules = list(ctx, 'br_rules');
  if (rules.length > 0) ctx.used.add('br_rules');
  const items = [
    ...labels.map((label) => phraseFor('ct_keep', label)),
    ...rules.map((label) => phraseFor('br_rules', label)),
  ];
  const extra = str(ctx, 'ct_keep_text');
  if (extra) {
    ctx.used.add('ct_keep_text');
    items.push(sanitize(extra));
  }
  return flattenCommas(items);
}

export function keepSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'keep', () => {
    const items = keepPhrases(ctx);
    return items.length > 0 ? `Keep exactly: ${andList(items)}.` : undefined;
  });
}

/** True when `item` appears in the text other than as part of a `no <item>` ban. */
function mentionsPositively(text: string, item: string): boolean {
  const pattern = new RegExp(
    `\\b${item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
    'g'
  );
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (text.slice(Math.max(0, start - 3), start) !== 'no ') return true;
  }
  return false;
}

/** Max five targeted bans (COMPILE-RULES section 3, line 11). `positive` is the text the sheet already says. */
export function avoidItems(
  ctx: Ctx,
  positive: string,
  options: { onlyCaptionsAndMusic?: boolean } = {}
): string[] {
  const labels = list(ctx, 'ct_avoid');
  if (labels.length > 0) ctx.used.add('ct_avoid');
  const items: string[] = flattenCommas(
    labels.map((label) => phraseFor('ct_avoid', label))
  );
  const text = str(ctx, 'ct_avoid_text');
  if (text) {
    ctx.used.add('ct_avoid_text');
    for (const piece of text.split(/[,;]/)) {
      const cleaned = sanitize(piece).replace(/^(no|without|avoid)\s+/i, '');
      if (cleaned.length > 0) items.push(cleaned);
    }
  }
  for (const label of list(ctx, 'cam_switch_off_pack')) {
    ctx.used.add('cam_switch_off_pack');
    items.push(phraseFor('cam_switch_off_pack', label).replace(/^no /i, ''));
  }
  const has = (word: string) =>
    items.some((item) => item.toLowerCase().includes(word));
  const grain = ctx.r.raw.pst_grain;
  if (typeof grain === 'string' && /afterwards$/.test(grain) && !has('grain'))
    items.push('artificial grain');
  const captionsInPost =
    ctx.r.raw.pst_caps === 'Added afterwards in Studio' ||
    ctx.r.raw.au_no_subs === true;
  if (captionsInPost && !has('caption') && !has('subtitle'))
    items.push('subtitles');
  const kept: string[] = [];
  const seen = new Set<string>();
  const musicWanted =
    hasRole(ctx, 'music') !== undefined ||
    ctx.r.raw.pst_music_mode === 'Reference track (audio reference)' ||
    ctx.r.raw.pst_music_mode === 'Describe it';
  const positiveLower = positive.toLowerCase();
  for (const item of items) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (options.onlyCaptionsAndMusic && !/caption|subtitle|music/.test(key))
      continue;
    const described = mentionsPositively(positiveLower, key);
    if ((musicWanted && /music/.test(key)) || described) {
      ctx.dropped.push({ id: `ct_avoid:${item}`, reason: 'conflict' });
      continue;
    }
    kept.push(item);
  }
  for (const extra of kept.slice(5))
    ctx.dropped.push({ id: `ct_avoid:${extra}`, reason: 'limit' });
  return kept.slice(0, 5);
}

export function avoidSection(
  ctx: Ctx,
  positive: string,
  options: { onlyCaptionsAndMusic?: boolean } = {}
): CompiledSection | undefined {
  return section(ctx, 'avoid', () => {
    const items = avoidItems(ctx, positive, options);
    return items.length > 0 ? `No ${items.join(', no ')}.` : undefined;
  });
}

// ---------- frames and playback (put in shot, start to end frames) ----------

export function framesSection(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'frames', () => {
    const first = hasRole(ctx, 'first_frame');
    const last = hasRole(ctx, 'last_frame');
    if (!first && !last) return undefined;
    const frames =
      first && last
        ? 'the exact start and end frames'
        : first
          ? 'the exact start frame'
          : 'the exact end frame';
    const speed = str(ctx, 'pst_speed');
    const playback = val(ctx, 'pst_playback');
    let tail = '';
    if (speed) {
      ctx.used.add('pst_speed');
      const slow = /slow motion/.test(phraseFor('pst_speed', speed));
      const seconds = spellNumber(Math.round(ctx.r.params.durationSeconds));
      if (slow && typeof playback === 'number') {
        ctx.used.add('pst_playback');
        tail = ` over ${seconds} seconds in slow motion for later ${playback}-second playback`;
      } else if (slow) tail = ' in slow motion';
    }
    return `Animate ${frames}${tail}.`;
  });
}
