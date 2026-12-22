/**
 * Studio's tools: what the hub lists, the address each opens at, and which
 * model runs it on this server. Every legacy tool address keeps working: it
 * opens Studio on the same tool (see `legacyStudioTool`).
 */

/** What a tool makes; decides the composer's controls and History's tiles. */
export type StudioMedia = 'image' | 'video' | 'audio';

/** The hub's sections, in order. */
export type StudioGroup = 'create' | 'people' | 'edit' | 'ads';

export const STUDIO_GROUPS: readonly StudioGroup[] = [
  'create',
  'people',
  'edit',
  'ads',
];

/** A model a tool can run, by its real name. */
export type StudioModel = {
  /** Stable id sent to the server. */
  id: string;
  /** The model's real, public name (not translated). */
  label: string;
};

export const STUDIO_TOOL_IDS = [
  'image',
  'video',
  'audio',
  'effects',
  'cinema',
  'dejavu',
  '3d',
  'canvas',
  'variant',
  'influencer',
  'edit',
  'shorts',
  'director',
  'dramedy',
  'ads',
  'marketing-studio',
] as const;

export type StudioToolId = (typeof STUDIO_TOOL_IDS)[number];

export type StudioTool = {
  id: StudioToolId;
  group: StudioGroup;
  media: StudioMedia;
  /**
   * Models this server can run for the tool. Empty means no provider is
   * connected here yet: the tool opens, says so, and Generate stays off.
   */
  models: readonly StudioModel[];
  /** Aspect ratios offered in the composer, first is the default. */
  aspects: readonly StudioAspect[];
};

/** The shapes the image model takes (`GenerateImageAspectRatio` on the server). */
export type StudioAspect = '1:1' | '4:3' | '3:4' | '16:9' | '9:16';

export const IMAGE_ASPECTS: readonly StudioAspect[] = [
  '3:4',
  '1:1',
  '4:3',
  '16:9',
  '9:16',
];

const VIDEO_ASPECTS: readonly StudioAspect[] = ['16:9', '9:16', '1:1'];

/** Google's Gemini image models (Nano Banana); the server runs `gemini-nano-banana-3`. */
export const NANO_BANANA: StudioModel = {
  id: 'nano-banana',
  label: 'Nano Banana',
};

export const STUDIO_TOOLS: readonly StudioTool[] = [
  {
    id: 'image',
    group: 'create',
    media: 'image',
    models: [NANO_BANANA],
    aspects: IMAGE_ASPECTS,
  },
  {
    id: 'video',
    group: 'create',
    media: 'video',
    models: [],
    aspects: VIDEO_ASPECTS,
  },
  {
    id: 'audio',
    group: 'create',
    media: 'audio',
    models: [],
    aspects: [],
  },
  {
    id: 'effects',
    group: 'create',
    media: 'video',
    models: [],
    aspects: VIDEO_ASPECTS,
  },
  {
    id: 'cinema',
    group: 'create',
    media: 'video',
    models: [],
    aspects: VIDEO_ASPECTS,
  },
  {
    id: 'dejavu',
    group: 'create',
    media: 'video',
    models: [],
    aspects: VIDEO_ASPECTS,
  },
  {
    id: '3d',
    group: 'create',
    media: 'image',
    models: [],
    aspects: IMAGE_ASPECTS,
  },
  {
    id: 'canvas',
    group: 'create',
    media: 'image',
    models: [],
    aspects: IMAGE_ASPECTS,
  },
  {
    id: 'variant',
    group: 'people',
    media: 'image',
    models: [],
    aspects: IMAGE_ASPECTS,
  },
  {
    id: 'influencer',
    group: 'people',
    media: 'image',
    models: [],
    aspects: IMAGE_ASPECTS,
  },
  {
    id: 'edit',
    group: 'edit',
    media: 'video',
    models: [],
    aspects: VIDEO_ASPECTS,
  },
  {
    id: 'shorts',
    group: 'edit',
    media: 'video',
    models: [],
    aspects: ['9:16'],
  },
  {
    id: 'director',
    group: 'edit',
    media: 'video',
    models: [],
    aspects: VIDEO_ASPECTS,
  },
  {
    id: 'dramedy',
    group: 'edit',
    media: 'video',
    models: [],
    aspects: ['9:16'],
  },
  {
    id: 'ads',
    group: 'ads',
    media: 'video',
    models: [],
    aspects: VIDEO_ASPECTS,
  },
  {
    id: 'marketing-studio',
    group: 'ads',
    media: 'image',
    models: [],
    aspects: IMAGE_ASPECTS,
  },
];

/**
 * The part of a tool's message keys (`studio.tool_<key>_label`, `_blurb`,
 * `_placeholder`) for each tool id; ids with dashes or a leading digit map to
 * a plain key.
 */
export const TOOL_MESSAGE_KEYS = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  effects: 'effects',
  cinema: 'cinema',
  dejavu: 'dejavu',
  '3d': '3d',
  canvas: 'canvas',
  variant: 'variant',
  influencer: 'influencer',
  edit: 'edit',
  shorts: 'shorts',
  director: 'director',
  dramedy: 'dramedy',
  ads: 'ads',
  'marketing-studio': 'marketingStudio',
} as const satisfies Record<StudioToolId, string>;

const BY_ID = new Map(STUDIO_TOOLS.map((tool) => [tool.id, tool]));

/** The tool with this id. */
export function studioTool(id: StudioToolId): StudioTool {
  const tool = BY_ID.get(id);
  if (!tool) throw new Error(`Unknown Studio tool ${id}`);
  return tool;
}

/** Whether a tool can generate on this server. */
export function isToolReady(tool: StudioTool): boolean {
  return tool.models.length > 0;
}

/** The hub's tools in one group, in catalog order. */
export function toolsInGroup(group: StudioGroup): StudioTool[] {
  return STUDIO_TOOLS.filter((tool) => tool.group === group);
}

/**
 * Old quewd.com tool addresses, each with the Studio tool it opens. Renamed
 * tools keep their old names here (`/motion` was Dejavu, `/character` was
 * Variant, `/ai/image` and `/ai/video` came from the public pages).
 */
export const LEGACY_STUDIO_PATHS = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  effects: 'effects',
  cinema: 'cinema',
  dejavu: 'dejavu',
  motion: 'dejavu',
  '3d': '3d',
  canvas: 'canvas',
  variant: 'variant',
  character: 'variant',
  influencer: 'influencer',
  shorts: 'shorts',
  director: 'director',
  dramedy: 'dramedy',
  ads: 'ads',
  'marketing-studio': 'marketing-studio',
} as const satisfies Record<string, StudioToolId>;

export type LegacyStudioPath = keyof typeof LEGACY_STUDIO_PATHS;

export const LEGACY_STUDIO_PATH_NAMES = Object.keys(LEGACY_STUDIO_PATHS) as [
  LegacyStudioPath,
  ...LegacyStudioPath[],
];

/** The Studio address an old tool address now opens. */
export function legacyStudioPath(legacy: LegacyStudioPath): string {
  return `/studio/${LEGACY_STUDIO_PATHS[legacy]}`;
}
