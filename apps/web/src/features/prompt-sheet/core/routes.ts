/**
 * What a generation route can take. The compiler converts what a route cannot take into words and
 * the linter says so (COMPILE-RULES pipeline step 2).
 *
 * The figures MIRROR `packages/api/modules/ai-providers/lib/video-capabilities.ts` (frames, references,
 * frames-or-references), `studio-model-additions.ts` (aspects, durations) and `higgsfield-contract.ts`
 * (the Seedance 2.5 edit and reference endpoints). This library is client-safe and dependency-free, so
 * it cannot import them; `packages/api/modules/ai-providers/lib/prompt-sheet-routes.test.ts` fails when
 * the two drift. Change both together.
 */
import type { ModelFamily, PromptSheet } from './types';

export interface RouteCapabilities {
  family: ModelFamily;
  /** Quewd model token this entry describes. */
  model: string;
  /** Most reference images the route takes (a Variant counts as an image). */
  maxReferences: number;
  /** A start frame can be attached. */
  startFrame: boolean;
  /** The route takes an end frame. */
  endFrame: boolean;
  /** The run cannot start without a start frame. */
  requiresStartFrame: boolean;
  /** Extra video references beyond the edit master (reference-to-video only). */
  takesVideoReference: boolean;
  /** Audio references. */
  takesAudioReference: boolean;
  /** True when start/end frames and reference images cannot be sent together. */
  framesOrReferences: boolean;
  /** Allowed whole-second durations, or "source" when the clip follows its source. */
  durations: readonly number[] | 'source';
  aspects: readonly string[];
  /**
   * Camera moves the platform applies itself from a picker (a "native" preset). Empty for every route Quewd
   * has today: all moves are written into the prompt. A move listed here is not named in the prompt.
   */
  nativeMoves: readonly string[];
  /** Trained state per Variant id; an id that is missing or not "ready" fails lint L-V01. */
  variants?: Readonly<Record<string, 'ready' | 'training' | 'failed'>>;
}

export const ROUTES: Readonly<Record<string, RouteCapabilities>> = {
  // Video page: text/image to video (video-capabilities.ts + studio-model-additions.ts).
  'hf-seedance-25': {
    family: 'seedance',
    model: 'hf-seedance-25',
    maxReferences: 30,
    startFrame: true,
    endFrame: true,
    requiresStartFrame: false,
    takesVideoReference: false,
    takesAudioReference: false,
    framesOrReferences: true,
    durations: Array.from({ length: 27 }, (_, index) => index + 4),
    aspects: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    nativeMoves: [],
  },
  // Live Edit: higgsfield-contract.ts `bytedance/seedance-2.5/video-edit` (image_urls max 9; audio_urls and
  // video_urls forbidden; duration and aspect_ratio forbidden, the clip follows its source).
  'hf-seedance-25-edit': {
    family: 'seedance',
    model: 'hf-seedance-25-edit',
    maxReferences: 9,
    startFrame: false,
    endFrame: false,
    requiresStartFrame: false,
    takesVideoReference: false,
    takesAudioReference: false,
    framesOrReferences: false,
    durations: 'source',
    aspects: ['Match source'],
    nativeMoves: [],
  },
  // Reference mode: higgsfield-contract.ts `bytedance/seedance-2.5/reference-to-video` (images 30, videos 10,
  // audios 10, duration 4 to 30, aspect incl. 21:9). Not offered on the Video page today.
  'hf-seedance-25-reference': {
    family: 'seedance',
    model: 'hf-seedance-25-reference',
    maxReferences: 30,
    startFrame: false,
    endFrame: false,
    requiresStartFrame: false,
    takesVideoReference: true,
    takesAudioReference: true,
    framesOrReferences: true,
    durations: [4, 5, 6, 8, 10, 12, 15, 20, 25, 30],
    aspects: ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
    nativeMoves: [],
  },
  'hf-kling-4': {
    family: 'kling',
    model: 'hf-kling-4',
    maxReferences: 0,
    startFrame: true,
    endFrame: true,
    requiresStartFrame: false,
    takesVideoReference: false,
    takesAudioReference: false,
    framesOrReferences: false,
    durations: [5, 10],
    aspects: ['16:9', '9:16', '1:1'],
    nativeMoves: [],
  },
  'hf-dop-turbo': {
    family: 'dop',
    model: 'hf-dop-turbo',
    maxReferences: 0,
    startFrame: true,
    endFrame: false,
    requiresStartFrame: true,
    takesVideoReference: false,
    takesAudioReference: false,
    framesOrReferences: false,
    durations: [5],
    aspects: [],
    nativeMoves: [],
  },
};

const DEFAULT_ROUTE_BY_FAMILY: Readonly<Record<ModelFamily, string>> = {
  seedance: 'hf-seedance-25',
  kling: 'hf-kling-4',
  dop: 'hf-dop-turbo',
  'generic-video': 'hf-seedance-25',
  'image-gpt': 'hf-seedance-25',
  'image-gemini': 'hf-seedance-25',
  'image-flux': 'hf-seedance-25',
  'image-soul': 'hf-seedance-25',
  speech: 'hf-seedance-25',
};

/** The route a sheet runs on: its model token when known, else the family default (edit tool gets the edit route). */
export function routeFor(
  sheet: PromptSheet,
  family: ModelFamily
): RouteCapabilities {
  const byModel = sheet.model ? ROUTES[sheet.model] : undefined;
  if (byModel) return byModel;
  if (family === 'seedance' && sheet.tool === 'edit-video')
    return ROUTES['hf-seedance-25-edit'] as RouteCapabilities;
  const fallback = ROUTES[DEFAULT_ROUTE_BY_FAMILY[family]] as RouteCapabilities;
  return { ...fallback, family };
}

export type MoveDelivery = 'native' | 'written';

/**
 * Whether a camera move is a platform built-in (the picker applies it, so the prompt only describes the
 * effect) or written in the prompt. The sheet's `mv_native` overrides the route's list.
 */
export function moveDelivery(
  move: string,
  route: RouteCapabilities,
  override?: string
): MoveDelivery {
  if (override === 'Platform built-in') return 'native';
  if (override === 'Written in the prompt') return 'written';
  return route.nativeMoves.includes(move) ? 'native' : 'written';
}
