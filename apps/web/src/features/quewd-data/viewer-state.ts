import { createSignal } from 'solid-js';
import type { QuewdFile } from './model';

/** How the viewer shows a file: as a picture, in the player, or not at all. */
export type QuewdFileView = 'image' | 'video' | 'other';

/** One file in the viewer. Its address is fresh for this opening and never stored. */
export type ViewedQuewdFile = {
  file: QuewdFile;
  view: QuewdFileView;
  url?: string;
  /** When the address was signed; it works for an hour. */
  signedAt?: number;
  /** No address could be had, or the browser could not draw what it got. */
  problem?: 'address' | 'format';
  /** Where a video starts or continues; cleared once it plays. */
  startAt?: number;
  /** Renewed after a failure and not played since: a second failure is final. */
  renewed?: boolean;
};

export type QuewdViewer = { files: ViewedQuewdFile[]; index: number };

/**
 * The imported file open in the app's media viewer. Kept apart from the
 * opening logic so the app root can watch it without loading the rest.
 */
export const [quewdViewer, setQuewdViewer] = createSignal<
  QuewdViewer | undefined
>();
