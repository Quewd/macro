import type { QuewdFile } from '@app/features/quewd-data/model';
import type { MediaSearchQuewdFile } from '@service-search/client';

/**
 * The most matches the strip lists; the service is asked for no more than
 * this, so the strip is one short row, never a second results page.
 */
export const MEDIA_STRIP_LIMIT = 8;

/** The fewest characters worth sending to the media search. */
const MIN_CHARS = 2;

/**
 * Whether typed Search text can mean a picture: plain words only. Operators
 * (`type:pdf`, `from:me`), minus words and quoted phrases narrow the text
 * search to something a picture cannot answer.
 */
export function isMediaSearchText(text: string): boolean {
  const q = text.trim();
  return (
    q.length >= MIN_CHARS &&
    !q.includes(':') &&
    !q.includes('"') &&
    !q.split(/\s+/).some((word) => word.startsWith('-'))
  );
}

/** The drive's file shape for a matched imported file, so its thumbnail applies. */
export function matchedQuewdFile(match: MediaSearchQuewdFile): QuewdFile {
  const mime = match.mime ?? undefined;
  return {
    id: match.fileId,
    name: match.name,
    type: mime?.split('/')[0] ?? 'document',
    mime,
    size: match.size,
  };
}

/** The best matching moment of a video in whole seconds; undefined for an image. */
export function matchSeconds(match: MediaSearchQuewdFile): number | undefined {
  const best = match.segments[0];
  if (!best || best.endMs <= 0) return undefined;
  return Math.floor(best.startMs / 1000);
}

/** `m:ss`, or `h:mm:ss` from an hour. */
export function clockLabel(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** A signed URL that starts a video at `seconds`. Images and 0 open as is. */
export function urlAtSeconds(url: string, seconds: number | undefined): string {
  if (!seconds) return url;
  return `${url.split('#')[0]}#t=${seconds}`;
}

/** With no Best Matches, the section follows this many text rows. */
export const MEDIA_STRIP_AFTER_ROWS = 3;

/**
 * The text row the picture-match section follows, or -1 for none: the last
 * Best Match, else the third row, else the last row when fewer. Never before
 * the first row, so rows already shown never move when it arrives.
 */
export function stripAfterRow(
  featured: number,
  rowCount: number,
  hasFiles: boolean
): number {
  if (!hasFiles || rowCount === 0) return -1;
  const after = featured > 0 ? featured : MEDIA_STRIP_AFTER_ROWS;
  return Math.min(after, rowCount) - 1;
}
