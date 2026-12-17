import { z } from 'zod';
import { DEFAULT_PEDAL_MAP, PEDAL_CHOICES, type PedalMap } from './controls';

interface Range {
  min: number;
  max: number;
  step: number;
  initial: number;
}
const range = (min: number, max: number, initial: number, step = 1): Range => ({
  min,
  max,
  step,
  initial,
});

export const RANGES = {
  /** Stage pixels on a 1920 × 1080 page. */
  textSize: range(24, 200, 74),
  /** Percent; 100 leaves a fifth of the page for the text. */
  marginX: range(0, 100, 86),
  marginY: range(0, 100, 66),
  lineSpacing: range(100, 200, 100, 5),
  textOpacity: range(10, 100, 100),
  brightness: range(10, 100, 100),
  /** 50 leaves the picture as it is. */
  contrast: range(10, 90, 50),
  scrollSpeed: range(1, 100, 40),
  /** 0 is the bottom of the text window, 100 its top. */
  readingPosition: range(0, 100, 10),
  pointerOpacity: range(5, 100, 42),
  pointerX: range(2, 98, 50),
  pointerY: range(2, 98, 66),
  /** The script editor's own text, in CSS pixels. */
  editorSize: range(12, 32, 15),
} as const;

export const FONTS = [
  'Arial',
  'Helvetica',
  'Inter',
  'Verdana',
  'Georgia',
  'Times New Roman',
  'Courier New',
] as const;
export const POINTERS = ['cross', 'snap', 'square', 'circle', 'dot'] as const;
export type Pointer = (typeof POINTERS)[number];
export const SCROLL_MODES = ['constant', 'voice'] as const;
export const COUNTDOWNS = [0, 3, 5, 10] as const;

/** Lines a minute at 100 percent scroll speed. */
const FULL_SPEED_ROWS = 60;
export const rowsPerMinute = (percent: number) =>
  (percent * FULL_SPEED_ROWS) / 100;
/** Faster and slower keys change the speed by this many percent. */
export const SPEED_STEP = 3;

const between = (value: Range) =>
  z.number().min(value.min).max(value.max).catch(value.initial);
const color = (initial: string) =>
  z
    .string()
    .regex(/^#[0-9a-f]{6}$/i)
    .catch(initial);
const flag = (initial: boolean) => z.boolean().catch(initial);

/** Unknown or damaged values fall back one by one, not all together. */
const Settings = z.object({
  font: z.enum(FONTS).catch('Arial'),
  textSize: between(RANGES.textSize),
  marginX: between(RANGES.marginX),
  marginY: between(RANGES.marginY),
  lineSpacing: between(RANGES.lineSpacing),
  textColor: color('#ffffff'),
  background: color('#000000'),
  textOpacity: between(RANGES.textOpacity),
  mirrorX: flag(false),
  mirrorY: flag(false),
  brightness: between(RANGES.brightness),
  contrast: between(RANGES.contrast),
  mode: z.enum(SCROLL_MODES).catch('constant'),
  /** Off: the scroll stops at the end of each chapter. */
  autoChapter: flag(true),
  scrollSpeed: between(RANGES.scrollSpeed),
  autoLoop: flag(false),
  readingPosition: between(RANGES.readingPosition),
  /** Only the line being read is at full strength. */
  highlight: flag(true),
  overlay: flag(true),
  pointer: z.enum(POINTERS).catch('square'),
  pointerColor: color('#2f6bff'),
  pointerOpacity: between(RANGES.pointerOpacity),
  pointerX: between(RANGES.pointerX),
  pointerY: between(RANGES.pointerY),
  /** Seconds before the text starts to move. */
  countdown: z.union(COUNTDOWNS.map((value) => z.literal(value))).catch(3),
  editorSize: between(RANGES.editorSize),
  pedal: z
    .tuple([
      z.enum(PEDAL_CHOICES),
      z.enum(PEDAL_CHOICES),
      z.enum(PEDAL_CHOICES),
    ])
    .catch([...DEFAULT_PEDAL_MAP] as PedalMap),
  /** The display the prompter was last put on; never the one Quewd was on. */
  display: z
    .object({ id: z.string(), name: z.string() })
    .nullable()
    .catch(null),
});
export type TeleprompterSettings = z.infer<typeof Settings>;

/** The settings that decide how the prompter's picture looks. */
export const Look = Settings.pick({
  font: true,
  textSize: true,
  marginX: true,
  marginY: true,
  lineSpacing: true,
  textColor: true,
  background: true,
  textOpacity: true,
  mirrorX: true,
  mirrorY: true,
  brightness: true,
  contrast: true,
  readingPosition: true,
  highlight: true,
  overlay: true,
  pointer: true,
  pointerColor: true,
  pointerOpacity: true,
  pointerX: true,
  pointerY: true,
  scrollSpeed: true,
});
export type Look = z.infer<typeof Look>;

export const DEFAULT_SETTINGS: TeleprompterSettings = Settings.parse({});

/** What a person typed or changed, kept on this device. */
const Drafts = z.object({
  /** Their own scripts. */
  own: z.array(z.object({ id: z.string(), text: z.string() })).catch([]),
  /** Edited order scripts by order id; the order itself never changes. */
  edits: z.record(z.string(), z.string()).catch({}),
});
export type TeleprompterDrafts = z.infer<typeof Drafts>;
export type OwnScript = TeleprompterDrafts['own'][number];

export const NO_DRAFTS: TeleprompterDrafts = { own: [], edits: {} };

function parseJson(raw: string | null): unknown {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function parseSettings(raw: string | null): TeleprompterSettings {
  const parsed = Settings.safeParse(parseJson(raw));
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export function parseDrafts(raw: string | null): TeleprompterDrafts {
  const parsed = Drafts.safeParse(parseJson(raw));
  return parsed.success ? parsed.data : NO_DRAFTS;
}

export const clampTo = (
  range: { min: number; max: number },
  value: number
): number => Math.min(range.max, Math.max(range.min, value));
