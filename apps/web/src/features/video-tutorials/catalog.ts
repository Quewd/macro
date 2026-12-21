import type { TutorialId } from './core/tutorial-id';

export type Tutorial = {
  id: TutorialId;
  /** "Learn how to use Quewd Mail" */
  readonly title: string;
  /** The block's name in a sentence, like "Quewd Mail". */
  readonly block: string;
  /** One line under the title in a row. */
  readonly snippet: string;
  /** The video's length, like "1:27". */
  readonly length: string;
  videoUrl: string;
  posterUrl: string;
};

/**
 * The tutorials that have a video. A block whose video isn't here renders no
 * tutorial entry, dialog or video.
 *
 * Empty on purpose (Eric, 2026-12-21: no Macro video anywhere): the videos
 * this held were Macro's own demos (Macro's presenter, its sidebar and an
 * "Ask Macro" button), so every "Watch tutorial" entry is hidden until Quewd
 * records its own. A new entry is `{ id, title, block, snippet, length,
 * videoUrl: webHostedUrl(video), posterUrl }`, as the tests' fixtures show.
 */
export const TUTORIALS: Partial<Record<TutorialId, Tutorial>> = {};
