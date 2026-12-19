/**
 * compile(sheet, family): turns a resolved sheet into the prompt text for one model family
 * (COMPILE-RULES sections 3 to 6). Deterministic: the same sheet, family and COMPILER_VERSION give
 * byte-identical output, whatever the key order of the input. Any change to compiled output must
 * bump COMPILER_VERSION (docs/PROMPT-SHEET.md).
 */
import {
  BUDGET_DROP_ORDER,
  moveInfo,
  phraseFor,
  TERSE_CUE_FIELDS,
  TERSE_CUE_PRIORITY,
} from './catalog';
import { type ResolvedSheet, type ResolveNote, resolve } from './resolve';
import {
  audioSection,
  avoidSection,
  beatsOf,
  beatsSection,
  CAMERA_ONLY_LOCK,
  type CompiledSection,
  type Ctx,
  cameraSection,
  criticalSection,
  type DroppedEntry,
  framesSection,
  gradeWords,
  hasRole,
  hookSection,
  keepPhrases,
  keepSection,
  lightClause,
  lightParts,
  lightSection,
  list,
  lookSection,
  newCtx,
  rolesSection,
  say,
  sayAll,
  section,
  settingParts,
  settingSection,
  str,
  subjectParts,
  subjectSection,
} from './sections';
import {
  andList,
  byteLength,
  capFirst,
  orList,
  sanitize,
  spellNumber,
  wordCount,
} from './text';
import type { FieldId, ModelFamily, PromptSheet } from './types';

/** Bump on ANY change to compiled output. A shipped version is frozen; changes become the next version. */
export const COMPILER_VERSION = '1.1.0';

export interface CompileResult {
  prompt: string;
  sections: CompiledSection[];
  compilerVersion: string;
  /** Fields, sections or bans left out, and why (budget, conflict, limit, cap). */
  dropped: DroppedEntry[];
  /** What is sent as parameters instead of prompt words. */
  params: Record<string, string | number | boolean>;
  wordCount: number;
  /** Resolver notes (conflict rules, DoP). */
  notes: ResolveNote[];
}

export interface FamilyLimits {
  /** Word budget the trimming step aims for (COMPILE-RULES "Length budgets"). */
  softWords: number;
  /** Hard cap: never exceeded. */
  hardWords: number;
  hardBytes: number;
}

const HARD_WORDS = 1000;
const HARD_BYTES = 2000;

/** The word budget and hard cap for a family and sheet. */
export function limitsFor(family: ModelFamily, r: ResolvedSheet): FamilyLimits {
  const seconds = r.params.durationSeconds;
  switch (family) {
    case 'seedance': {
      const soft = r.edit
        ? 200
        : seconds <= 5
          ? 170
          : seconds <= 10
            ? 230
            : 240;
      return { softWords: soft, hardWords: HARD_WORDS, hardBytes: HARD_BYTES };
    }
    case 'kling':
      return { softWords: 230, hardWords: HARD_WORDS, hardBytes: HARD_BYTES };
    case 'generic-video':
      return { softWords: 200, hardWords: HARD_WORDS, hardBytes: HARD_BYTES };
    case 'dop':
      return { softWords: 40, hardWords: 60, hardBytes: 400 };
    case 'image-gpt':
      return { softWords: 150, hardWords: HARD_WORDS, hardBytes: HARD_BYTES };
    case 'image-gemini':
      return { softWords: 120, hardWords: HARD_WORDS, hardBytes: HARD_BYTES };
    case 'image-flux':
    case 'image-soul':
      return { softWords: 80, hardWords: 80, hardBytes: 800 };
    case 'speech':
      return {
        softWords: Number.MAX_SAFE_INTEGER,
        hardWords: 1000,
        hardBytes: 5000,
      };
  }
}

interface Built {
  sections: CompiledSection[];
  /** Separator between sections in the final prompt. */
  joiner: string;
  dropped: DroppedEntry[];
}

function present(
  items: ReadonlyArray<CompiledSection | undefined>
): CompiledSection[] {
  return items.filter((item): item is CompiledSection => item !== undefined);
}

function positiveText(sections: readonly CompiledSection[]): string {
  return sections.map((s) => s.text).join(' ');
}

// ---------- Seedance ----------

function editSentence(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'edit', () => {
    const master = hasRole(ctx, 'edit_master');
    const tag = master?.tag ?? '@Video1';
    if (ctx.r.intent === 'camera_only') return `Camera-only edit of ${tag}.`;
    const changes = list(ctx, 'ct_change');
    if (changes.length > 0) ctx.used.add('ct_change');
    const words = str(ctx, 'au_dialogue');
    const performance = new Set([
      'Mouth and lip-sync',
      'Facial expression',
      'Hand gestures',
    ]);
    if (changes.length > 0 && changes.every((c) => performance.has(c))) {
      if (words) ctx.used.add('au_dialogue');
      ctx.consumed.add('au_dialogue');
      if (changes.length === 1 && changes[0] === 'Mouth and lip-sync') {
        return `Edit ${tag}. Change only the lips, jaw, teeth and tongue so they articulate these words; facial expression, eyes, head pose, hands and gestures stay frame for frame from the source.`;
      }
      const parts = changes.map((c) => phraseFor('ct_change', c));
      const script = words
        ? `this script: «${sanitize(words)}»`
        : 'the performance';
      return `Edit ${tag}. Make the ${andList(parts)} match the vibe, words and feeling of ${script}.`;
    }
    const main = str(ctx, 'act_main');
    if (main) {
      ctx.used.add('act_main');
      ctx.consumed.add('act_main');
    }
    const mode = str(ctx, 'ct_mode');
    const verb =
      mode === 'Change ONLY the things I tick'
        ? 'change only the'
        : 'change the';
    const changeText =
      changes.length > 0
        ? `${verb} ${andList(changes.map((c) => phraseFor('ct_change', c)))}`
        : '';
    const body = [changeText, main ? sanitize(main) : '']
      .filter((s) => s.length > 0)
      .join(': ');
    return body ? `Edit ${tag}: ${body}.` : `Edit ${tag}.`;
  });
}

function editKeep(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'keep', () => {
    const items = keepPhrases(ctx);
    const mode = str(ctx, 'ct_mode');
    if (items.length === 0)
      return mode ? 'Everything else unchanged.' : undefined;
    const camera = list(ctx, 'ct_keep').includes('Camera and framing');
    const lock = camera ? ', locked-off, no zoom, no reframing, no cuts' : '';
    return `Everything else unchanged: keep the ${andList(items)} exactly as in the source${lock}.`;
  });
}

function subjectIfAny(
  ctx: Ctx,
  requireItems: boolean
): CompiledSection | undefined {
  return section(ctx, 'subject', () => {
    const { name, actType, items } = subjectParts(ctx);
    const explicit = ctx.r.raw.subj_name !== undefined;
    if (items.length === 0 && !actType && (requireItems || !explicit))
      return undefined;
    const head = actType ? `${capFirst(name)} is ${actType}` : capFirst(name);
    return `${head}${items.length > 0 ? `, ${items.join(', ')}` : ''}.`;
  });
}

function buildSeedance(r: ResolvedSheet, skip: ReadonlySet<FieldId>): Built {
  const ctx = newCtx(r, skip, true);
  const out: Array<CompiledSection | undefined> = [];
  const beats = beatsOf(ctx).length > 0;
  if (r.intent === 'camera_only') {
    out.push(editSentence(ctx), criticalSection(ctx), cameraSection(ctx));
    out.push({ id: 'lock', text: CAMERA_ONLY_LOCK, fields: [] });
    out.push(avoidSection(ctx, positiveText(present(out))));
    return { sections: present(out), joiner: '\n', dropped: ctx.dropped };
  }
  if (r.edit) {
    out.push(
      editSentence(ctx),
      criticalSection(ctx),
      editKeep(ctx),
      rolesSection(ctx)
    );
    out.push(subjectIfAny(ctx, true), settingSection(ctx));
    out.push(
      beats ? beatsSection(ctx, 'seedance') : cameraSection(ctx),
      lightSection(ctx),
      lookSection(ctx)
    );
    out.push(hookSection(ctx), audioSection(ctx));
    out.push(avoidSection(ctx, positiveText(present(out))));
    return { sections: present(out), joiner: '\n', dropped: ctx.dropped };
  }
  out.push(criticalSection(ctx), framesSection(ctx), rolesSection(ctx));
  if (beats)
    out.push(
      settingSection(ctx),
      lightSection(ctx),
      lookSection(ctx),
      beatsSection(ctx, 'seedance')
    );
  else
    out.push(
      subjectSection(ctx),
      settingSection(ctx),
      cameraSection(ctx),
      lightSection(ctx),
      lookSection(ctx)
    );
  out.push(
    hookSection(ctx, {
      speedConsumed:
        hasRole(ctx, 'first_frame') !== undefined ||
        hasRole(ctx, 'last_frame') !== undefined,
    })
  );
  out.push(audioSection(ctx), keepSection(ctx));
  out.push(avoidSection(ctx, positiveText(present(out))));
  return { sections: present(out), joiner: '\n', dropped: ctx.dropped };
}

// ---------- Kling and generic video ----------

function buildKling(r: ResolvedSheet, skip: ReadonlySet<FieldId>): Built {
  const ctx = newCtx(r, skip, false);
  const out: Array<CompiledSection | undefined> = [];
  const beats = beatsOf(ctx).length > 0;
  out.push(criticalSection(ctx), settingSection(ctx));
  if (beats)
    out.push(lightSection(ctx), lookSection(ctx), beatsSection(ctx, 'kling'));
  else
    out.push(
      subjectSection(ctx),
      cameraSection(ctx),
      lightSection(ctx),
      lookSection(ctx)
    );
  out.push(hookSection(ctx), audioSection(ctx, 'kling'));
  out.push(
    avoidSection(ctx, positiveText(present(out)), {
      onlyCaptionsAndMusic: true,
    })
  );
  return { sections: present(out), joiner: ' ', dropped: ctx.dropped };
}

function buildGenericVideo(
  r: ResolvedSheet,
  skip: ReadonlySet<FieldId>
): Built {
  const ctx = newCtx(r, skip, false);
  const out: Array<CompiledSection | undefined> = [
    criticalSection(ctx),
    subjectSection(ctx),
    settingSection(ctx),
    cameraSection(ctx),
    lightSection(ctx),
    lookSection(ctx),
    hookSection(ctx),
    audioSection(ctx),
  ];
  return { sections: present(out), joiner: ' ', dropped: ctx.dropped };
}

// ---------- DoP: the camera clause only ----------

function buildDop(r: ResolvedSheet, skip: ReadonlySet<FieldId>): Built {
  const ctx = newCtx(r, skip, true);
  const body = section(ctx, 'body', () => {
    const label = str(ctx, 'cam_move');
    const match = str(ctx, 'cam_match');
    const locked =
      label === 'Static, locked-off' || match === 'Locked-off, no movement';
    const info = label ? moveInfo(label) : undefined;
    if (!locked && !info) return undefined;
    if (label) ctx.used.add('cam_move');
    const head = locked
      ? 'LOCKED-OFF camera move.'
      : `${info?.caps ?? ''} camera move.`;
    const details = [
      locked ? '' : phraseOf(ctx, 'cam_speed'),
      locked ? '' : phraseOf(ctx, 'cam_dir'),
      locked ? '' : phraseOf(ctx, 'cam_ease'),
    ].filter((s) => s.length > 0);
    return details.length > 0
      ? `${head} ${capFirst(details.join(', '))}.`
      : head;
  });
  return { sections: present([body]), joiner: ' ', dropped: ctx.dropped };
}

function phraseOf(ctx: Ctx, id: FieldId): string {
  const v = str(ctx, id);
  if (!v) return '';
  ctx.used.add(id);
  return phraseFor(id, v);
}

// ---------- images ----------

const IMAGE_ROLE_NOUN: Readonly<Record<string, string>> = {
  identity: 'the person',
  wardrobe: 'the clothing',
  product: 'the product',
  scene: 'the background',
  style: 'the style reference',
  composition: 'the composition guide',
  edit_master: 'the picture to edit',
};

function imageInputs(ctx: Ctx): CompiledSection | undefined {
  return section(ctx, 'inputs', () => {
    const images = ctx.r.references.filter(
      (ref) => ref.kind === 'image' || ref.kind === 'variant'
    );
    if (images.length === 0) return undefined;
    return images
      .map(
        (ref, index) =>
          `Image ${index + 1}: ${IMAGE_ROLE_NOUN[ref.role] ?? ref.role.replace(/_/g, ' ')}.`
      )
      .join(' ');
  });
}

function imageRegion(ctx: Ctx): { region: string; changes: string[] } {
  const changes = list(ctx, 'ct_change');
  if (changes.length > 0) ctx.used.add('ct_change');
  const explicit = str(ctx, 'img_region');
  if (explicit) {
    ctx.used.add('img_region');
    return { region: sanitize(explicit), changes };
  }
  const phrases = changes.map((c) => phraseFor('ct_change', c));
  return {
    region: phrases.length > 0 ? `the ${andList(phrases)}` : '',
    changes,
  };
}

function imageChangeClause(ctx: Ctx, changes: readonly string[]): string {
  const parts: string[] = [];
  for (const change of changes) {
    if (change === 'Lighting') parts.push(lightClause(ctx));
    else if (change === 'Wardrobe')
      parts.push(
        ...sayAll(ctx, [
          'subj_top',
          'subj_sleeve',
          'subj_outer',
          'subj_head',
          'subj_eyewear',
        ])
      );
    else if (change === 'Background / place') parts.push(...settingParts(ctx));
    else if (change === 'Colour grade') parts.push(...gradeWords(ctx));
  }
  return parts.filter((p) => p.length > 0).join('; ');
}

function imageEditSections(
  ctx: Ctx,
  family: 'image-gpt' | 'image-gemini'
): CompiledSection[] {
  const out: Array<CompiledSection | undefined> = [imageInputs(ctx)];
  const { region, changes } = imageRegion(ctx);
  const clause = imageChangeClause(ctx, changes);
  const keep = section(ctx, 'keep', () => {
    const items = keepPhrases(ctx);
    return items.length > 0 ? items.join(', ') : undefined;
  });
  if (family === 'image-gemini') {
    out.push(
      section(ctx, 'body', () => {
        const lead = region
          ? `Edit this photograph: change only ${region}${clause ? ` to ${clause}` : ''}.`
          : 'Edit this photograph.';
        const keepText = keep ? ` Keep ${keep.text} exactly the same.` : '';
        return `${lead}${keepText} Do not change any other elements of the image.`;
      })
    );
    return present(out);
  }
  out.push({ id: 'scene', text: 'Scene: the same photograph.', fields: [] });
  out.push(
    section(ctx, 'edit', () =>
      region
        ? `Change only ${region}${clause ? `: ${clause}` : ''}.`
        : undefined
    )
  );
  if (keep)
    out.push({
      id: 'keep',
      text: `Keep unchanged: ${keep.text}.`,
      fields: keep.fields,
    });
  out.push(
    section(ctx, 'constraints', () => {
      const bans = avoidItemsFlat(ctx, positiveText(present(out)));
      return `Constraints: Do not change anything else.${bans.length > 0 ? ` No ${orList(bans)}.` : ''}`;
    })
  );
  return present(out);
}

function avoidItemsFlat(ctx: Ctx, positive: string): string[] {
  const section = avoidSection(ctx, positive);
  if (!section) return [];
  return section.text.replace(/^No /, '').replace(/\.$/, '').split(/, no /);
}

function imageCreateGpt(ctx: Ctx): CompiledSection[] {
  const out: Array<CompiledSection | undefined> = [imageInputs(ctx)];
  out.push(
    section(ctx, 'scene', () => {
      const parts = [
        ...settingParts(ctx),
        ...sayAll(ctx, ['lt_time', 'lt_weather']),
      ];
      return parts.length > 0 ? `Scene: ${parts.join(', ')}.` : undefined;
    })
  );
  out.push(
    section(ctx, 'subject', () => {
      const { name, actType, items } = subjectParts(ctx);
      const extras = sayAll(ctx, [
        'img_pose',
        'img_frame',
        'img_bg',
        'img_text',
      ]);
      const parts = [name, actType, ...extras, ...items].filter(
        (p) => p.length > 0
      );
      return parts.length > 0 ? `Subject: ${parts.join(', ')}.` : undefined;
    })
  );
  out.push(
    section(ctx, 'details', () => {
      const camera = sayAll(ctx, [
        'cam_size',
        'cam_angle',
        'cam_body',
        'cam_format',
        'cam_lens',
        'cam_focal',
        'cam_aperture',
        'cam_dof',
        'cam_focus',
      ]);
      const parts = [...camera, ...lightParts(ctx), ...gradeWords(ctx)];
      return parts.length > 0 ? `Details: ${parts.join(', ')}.` : undefined;
    })
  );
  out.push(
    section(ctx, 'constraints', () => {
      const keep = keepPhrases(ctx);
      const bans = avoidItemsFlat(ctx, positiveText(present(out)));
      const noText =
        ctx.r.fields.img_text === undefined && !bans.some((b) => /text/.test(b))
          ? ['extra text']
          : [];
      const noList = [...bans, ...noText];
      const bits = [
        keep.length > 0 ? `Keep exactly: ${andList(keep)}.` : '',
        noList.length > 0 ? `No ${orList(noList)}.` : '',
      ];
      const text = bits.filter((b) => b.length > 0).join(' ');
      return text ? `Constraints: ${text}` : undefined;
    })
  );
  return present(out);
}

function imageCreateGemini(ctx: Ctx): CompiledSection[] {
  const body = section(ctx, 'body', () => {
    const { name, actType, items } = subjectParts(ctx);
    const subject = [name, actType ? `is ${actType}` : '', ...items.slice(0, 4)]
      .filter((p) => p.length > 0)
      .join(', ');
    const parts = [
      say(ctx, 'cam_size'),
      subject,
      ...settingParts(ctx),
      ...lightParts(ctx),
      say(ctx, 'cam_angle'),
      say(ctx, 'cam_lens'),
      say(ctx, 'cam_focal'),
    ].filter((p) => p.length > 0);
    return `A photograph: ${parts.join(', ')}.`;
  });
  return present([imageInputs(ctx), body]);
}

function imageCreateTerse(ctx: Ctx): CompiledSection[] {
  const body = section(ctx, 'body', () => {
    const { name, actType, items } = subjectParts(ctx);
    const lead = [name, actType, ...items.slice(0, 2)]
      .filter((p) => p.length > 0)
      .join(', ');
    const place = settingParts(ctx).slice(0, 2);
    const cues: string[] = [];
    for (const cue of TERSE_CUE_PRIORITY) {
      if (cues.length >= 3) break;
      const text = sayAll(ctx, TERSE_CUE_FIELDS[cue]).join(', ');
      if (text) cues.push(text);
    }
    return (
      [lead, ...place, ...cues].filter((p) => p.length > 0).join(', ') + '.'
    );
  });
  return present([body]);
}

function buildImage(r: ResolvedSheet, skip: ReadonlySet<FieldId>): Built {
  const ctx = newCtx(r, skip, false);
  const family = r.family;
  let sections: CompiledSection[];
  if (family === 'image-gpt')
    sections =
      r.intent === 'img_edit'
        ? imageEditSections(ctx, 'image-gpt')
        : imageCreateGpt(ctx);
  else if (family === 'image-gemini')
    sections =
      r.intent === 'img_edit'
        ? imageEditSections(ctx, 'image-gemini')
        : imageCreateGemini(ctx);
  else sections = imageCreateTerse(ctx);
  return {
    sections,
    joiner:
      family === 'image-gemini' ? ' ' : family === 'image-gpt' ? '\n' : ' ',
    dropped: ctx.dropped,
  };
}

// ---------- speech ----------

const EAR_SPELLINGS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bQuewd\b/g, 'Queued'],
];

const DELIVERY_TAG: Readonly<Record<string, string>> = {
  'Warm and friendly': '[warm]',
  Excited: '[excited]',
  'Calm and measured': '[calm]',
  'Whisper, confidential': '[whispers]',
  Serious: '[serious]',
  Playful: '[playful]',
  Sad: '[sad]',
  Urgent: '[urgent]',
  Deadpan: '[deadpan]',
  Storytelling: '[storytelling]',
};

/** Spells out digits, currency and percentages for the ear (ElevenLabs normalisation). */
export function spellForSpeech(text: string): string {
  let out = text.replace(
    /\$(\d[\d,]*)(?:\.(\d{2}))?/g,
    (_m, whole: string, cents: string | undefined) => {
      const dollars = Number.parseInt(whole.replace(/,/g, ''), 10);
      const base = `${spellNumber(dollars)} ${dollars === 1 ? 'dollar' : 'dollars'}`;
      return cents && cents !== '00'
        ? `${base} and ${spellNumber(Number.parseInt(cents, 10))} cents`
        : base;
    }
  );
  out = out.replace(
    /\b(\d[\d,]*)%/g,
    (_m, digits: string) =>
      `${spellNumber(Number.parseInt(digits.replace(/,/g, ''), 10))} percent`
  );
  out = out.replace(
    /\b(\d{1,3}(?:,\d{3})+|\d{1,6})\b/g,
    (match: string, digits: string, offset: number, whole: string) => {
      const before = whole.charAt(offset - 1);
      const after = whole.slice(
        offset + match.length,
        offset + match.length + 2
      );
      if (/[\d.,]/.test(before) || /^[.,]\d/.test(after)) return match;
      return spellNumber(Number.parseInt(digits.replace(/,/g, ''), 10));
    }
  );
  for (const [pattern, spelling] of EAR_SPELLINGS)
    out = out.replace(pattern, spelling);
  return out;
}

const TTS_MODEL_IDS: Readonly<Record<string, string>> = {
  'Eleven v4 (recommended)': 'eleven_v4',
  'Eleven v3': 'eleven_v3',
  'Multilingual v2': 'eleven_multilingual_v2',
  'Flash v2.5 (fast)': 'eleven_flash_v2_5',
};

function buildSpeech(r: ResolvedSheet, skip: ReadonlySet<FieldId>): Built {
  const ctx = newCtx(r, skip, false);
  const body = section(ctx, 'speech', () => {
    const raw = str(ctx, 'tts_text');
    if (!raw) return undefined;
    ctx.used.add('tts_text');
    const model = str(ctx, 'tts_model') ?? 'Eleven v4 (recommended)';
    const tagModel = model.startsWith('Eleven v');
    let text = spellForSpeech(sanitize(raw));
    text = tagModel
      ? text.replace(/\s*\[pause\]\s*/gi, '... ').replace(/\.{4,}/g, '...')
      : text.replace(/\s*\[pause\]\s*/gi, ' <break time="0.6s" /> ');
    const tags: string[] = [];
    if (tagModel) {
      const delivery = str(ctx, 'au_delivery');
      const fromDelivery = delivery ? DELIVERY_TAG[delivery] : undefined;
      if (fromDelivery) {
        ctx.used.add('au_delivery');
        tags.push(fromDelivery);
      }
      for (const tag of list(ctx, 'tts_tags')) {
        ctx.used.add('tts_tags');
        const lower = tag.toLowerCase();
        if (!tags.includes(lower)) tags.push(lower);
      }
    } else text = text.replace(/\[[^\]]+\]\s*/g, '');
    return `${tags.length > 0 ? `${tags.join(' ')} ` : ''}${text}`.trim();
  });
  return { sections: present([body]), joiner: ' ', dropped: ctx.dropped };
}

// ---------- assembly, budget and the hard cap ----------

function build(
  r: ResolvedSheet,
  family: ModelFamily,
  skip: ReadonlySet<FieldId>
): Built {
  switch (family) {
    case 'seedance':
      return buildSeedance(r, skip);
    case 'kling':
      return buildKling(r, skip);
    case 'generic-video':
      return buildGenericVideo(r, skip);
    case 'dop':
      return buildDop(r, skip);
    case 'speech':
      return buildSpeech(r, skip);
    default:
      return buildImage({ ...r, family }, skip);
  }
}

function join(built: Built): string {
  return built.sections.map((s) => s.text).join(built.joiner);
}

/** Drops whole sections from the end of the priority list until the text fits; truncates only as a last resort. */
const CAP_DROP_ORDER: readonly string[] = [
  'look',
  'hook',
  'keep',
  'avoid',
  'light',
  'setting',
  'audio',
  'roles',
  'inputs',
];

function truncateToCap(
  text: string,
  maxWords: number,
  maxBytes: number
): string {
  const words = text.split(/(\s+)/);
  let out = '';
  let count = 0;
  for (const piece of words) {
    const isWord = /\S/.test(piece);
    if (isWord && count + 1 > maxWords) break;
    if (byteLength(out + piece) > maxBytes) break;
    out += piece;
    if (isWord) count += 1;
  }
  return out.trim();
}

function paramsOf(r: ResolvedSheet): Record<string, string | number | boolean> {
  const params: Record<string, string | number | boolean> = {
    aspect: r.params.aspect,
    resolution: r.params.resolution,
    durationSeconds: r.params.durationSeconds,
    bitrate: r.params.bitrate,
    draft: r.params.draft,
    soundOn: r.params.soundOn,
  };
  if (r.params.seed !== undefined) params.seed = r.params.seed;
  if (r.family === 'speech') {
    const model =
      typeof r.raw.tts_model === 'string'
        ? r.raw.tts_model
        : 'Eleven v4 (recommended)';
    params.ttsModel = TTS_MODEL_IDS[model] ?? 'eleven_v4';
    const speed = typeof r.raw.tts_speed === 'number' ? r.raw.tts_speed : 1;
    params.ttsSpeed = Math.min(1.2, Math.max(0.7, speed));
  }
  return params;
}

export function compile(
  sheet: PromptSheet,
  family?: ModelFamily
): CompileResult {
  const r = resolve(sheet, family);
  const fam = r.family;
  const limits = limitsFor(fam, r);
  const skip = new Set<FieldId>();
  const dropped: DroppedEntry[] = [];
  let built = build(r, fam, skip);
  let prompt = join(built);
  for (const id of BUDGET_DROP_ORDER) {
    if (wordCount(prompt) <= limits.softWords) break;
    if (!built.sections.some((s) => s.fields.includes(id))) continue;
    skip.add(id);
    dropped.push({ id, reason: 'budget' });
    built = build(r, fam, skip);
    prompt = join(built);
  }
  for (const entry of built.dropped) dropped.push(entry);

  // Hard cap: never exceeded.
  let sections = built.sections;
  const over = (text: string) =>
    wordCount(text) > limits.hardWords || byteLength(text) > limits.hardBytes;
  if (over(prompt)) {
    for (const id of CAP_DROP_ORDER) {
      if (!over(prompt)) break;
      if (!sections.some((s) => s.id === id)) continue;
      sections = sections.filter((s) => s.id !== id);
      dropped.push({ id, reason: 'cap' });
      prompt = sections.map((s) => s.text).join(built.joiner);
    }
    if (over(prompt)) {
      prompt = truncateToCap(prompt, limits.hardWords, limits.hardBytes);
      dropped.push({ id: 'truncated', reason: 'cap' });
      sections = [{ id: 'body', text: prompt, fields: [] }];
    }
  }
  const final = sanitize2(prompt);
  return {
    prompt: final,
    sections,
    compilerVersion: COMPILER_VERSION,
    dropped,
    params: paramsOf(r),
    wordCount: wordCount(final),
    notes: r.notes,
  };
}

/** Last guard: no em or en dash ever leaves the compiler (L-X03). Newlines between sections are kept. */
function sanitize2(text: string): string {
  return text.replace(/\s*[–—]\s*/g, ', ');
}
