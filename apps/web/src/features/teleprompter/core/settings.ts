import { z } from 'zod';
import { DEFAULT_PEDAL_MAP, PEDAL_CHOICES, type PedalMap } from './controls';

export const SPEED = { min: 4, max: 120, step: 1, initial: 24 } as const;
export const FONT_SIZE = { min: 48, max: 200, step: 4, initial: 96 } as const;
export const COUNTDOWNS = [0, 3, 5, 10] as const;
/** Where the line being read sits, as a percent of the height from the top. */
export const READING = { min: 10, max: 80, step: 1, initial: 36 } as const;
/** Stage pixels left empty on each side of the text. */
export const MARGIN = { min: 80, max: 720, step: 40, initial: 160 } as const;
/** Where the mark for the lens sits, as a percent of the height from the top. */
export const MARKER = { min: 5, max: 95, step: 1, initial: 55 } as const;

/** Faster and slower keys change the speed by this many rows a minute. */
export const SPEED_STEP = 2;

const between = (range: { min: number; max: number; initial: number }) =>
  z.number().min(range.min).max(range.max).catch(range.initial);

/** Unknown or damaged values fall back one by one, not all together. */
const Settings = z.object({
  /** Rows a minute. */
  speed: between(SPEED),
  /** Stage pixels. */
  fontSize: between(FONT_SIZE),
  mirrorX: z.boolean().catch(false),
  mirrorY: z.boolean().catch(false),
  readingLine: between(READING),
  margin: between(MARGIN),
  /** Only the line being read is at full strength. */
  highlight: z.boolean().catch(true),
  marker: z.boolean().catch(false),
  markerHeight: between(MARKER),
  /** Seconds before the text starts to move. */
  countdown: z.union(COUNTDOWNS.map((value) => z.literal(value))).catch(3),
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
