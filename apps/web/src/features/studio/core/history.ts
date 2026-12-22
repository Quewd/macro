/**
 * Studio History on the wire (`studio_generations` crate): one row per thing a
 * person made, newest first, and the pure rules the views apply to them.
 */
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { StudioAspect } from './tools';

export const STUDIO_GENERATION_SCHEMA = z.object({
  id: z.string(),
  tool: z.string(),
  model: z.string(),
  mediaType: z.enum(['image', 'video', 'audio']),
  prompt: z.string(),
  aspectRatio: z.string().nullish(),
  url: z.string(),
  staticFileId: z.string().nullish(),
  width: z.number().int().nullish(),
  height: z.number().int().nullish(),
  documentId: z.string().nullish(),
  createdAt: z.string(),
});

export type StudioGeneration = z.infer<typeof STUDIO_GENERATION_SCHEMA>;

export const HISTORY_PAGE_SCHEMA = z.object({
  generations: z.array(STUDIO_GENERATION_SCHEMA),
  hasMore: z.boolean(),
});

export type HistoryPage = z.infer<typeof HISTORY_PAGE_SCHEMA>;

/**
 * An image that was made and paid for but whose History row the server could
 * not write (`PendingHistoryRecord`). Sent back to record it, once.
 */
export const PENDING_RECORD_SCHEMA = z.object({
  generationId: z.string(),
  staticFileId: z.string(),
  url: z.string(),
  prompt: z.string(),
  aspectRatio: z.string().nullish(),
  width: z.number().int().nullish(),
  height: z.number().int().nullish(),
  documentId: z.string().nullish(),
});

export type PendingRecord = z.infer<typeof PENDING_RECORD_SCHEMA>;

/** Where the next History page starts: strictly older than this row. */
export type HistoryCursor = { createdAt: string; id: string };

/** History's page size; the server allows up to 100. */
export const HISTORY_PAGE_SIZE = 60;

/** Reference images the image model takes at once. */
export const MAX_REFERENCES = 3;

/** The cursor for the page after `page`, or `undefined` at the end. */
export function nextHistoryCursor(
  page: HistoryPage
): HistoryCursor | undefined {
  if (!page.hasMore) return;
  const last = page.generations.at(-1);
  if (!last) return;
  return { createdAt: last.createdAt, id: last.id };
}

/** The server's name for a composer shape (`GenerateImageAspectRatio`). */
export function serverAspect(aspect: StudioAspect) {
  return match(aspect)
    .with('1:1', () => 'square' as const)
    .with('4:3', () => 'landscape' as const)
    .with('3:4', () => 'portrait' as const)
    .with('16:9', () => 'widescreen' as const)
    .with('9:16', () => 'tall' as const)
    .exhaustive();
}

/** CSS `aspect-ratio` for a tile: the real pixels, else the asked shape. */
export function tileAspect(generation: StudioGeneration): string {
  if (generation.width && generation.height) {
    return `${generation.width} / ${generation.height}`;
  }
  const shape = generation.aspectRatio?.split(':').map(Number);
  if (shape?.length === 2 && shape.every((n) => Number.isFinite(n) && n > 0)) {
    return `${shape[0]} / ${shape[1]}`;
  }
  return '1 / 1';
}

/** Why a generation failed, as the composer words it. */
export type GenerateFailure =
  | 'allowance'
  | 'refused'
  | 'unavailable'
  | 'badRequest'
  | 'notRecorded'
  | 'generic';

/** The failure a server status means (`GenerateImageFailure`). */
export function generateFailureFor(status: number): GenerateFailure {
  if (status === 402) return 'allowance';
  if (status === 422) return 'refused';
  if (status === 503) return 'unavailable';
  if (status === 400) return 'badRequest';
  return 'generic';
}

/** A file name for a download or an Assets copy, from the prompt. */
export function generationFileName(generation: StudioGeneration): string {
  const words = generation.prompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 6)
    .join('-');
  const extension = match(generation.mediaType)
    .with('image', () => 'png')
    .with('video', () => 'mp4')
    .with('audio', () => 'mp3')
    .exhaustive();
  return `${words || 'studio'}-${generation.id.slice(-6)}.${extension}`;
}
