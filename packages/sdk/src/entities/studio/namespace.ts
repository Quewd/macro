import { type IterationOptions, iterate, paginate, unwrap } from '../../utils';
import type { QuewdClient } from '../../utils/client';
import type { Document } from '../documents/document';
import type { StaticImage } from '../images/image';
import {
  type GenerateImageAspectRatio,
  toImageReference,
} from '../images/namespace';
import { Project } from '../projects/project';
import { StudioGeneration } from './generation';
import { notRecorded, recordHistory } from './record';

/** A picture to make with Studio's image tool. */
export interface StudioImageOptions {
  /** Description of the image: subject, style, composition, colours, mood. */
  prompt: string;
  /**
   * Shape: `square` (the default), `landscape`, `portrait`, `widescreen` or
   * `tall`.
   */
  aspectRatio?: GenerateImageAspectRatio;
  /**
   * Up to three images to edit or draw from, in the order the prompt refers
   * to them: image documents, or static images such as an earlier
   * generation's `image`.
   */
  referenceImages?: (Document | StaticImage)[];
}

/** Which History items to list. */
export interface StudioHistoryOptions extends IterationOptions {
  /** Only this Studio tool's items, e.g. `image`. */
  tool?: string;
  /** Items fetched per request, at most 100. */
  pageSize?: number;
}

type HistoryCursor = { beforeCreatedAt: string; beforeId: string };

/**
 * Studio: make pictures with AI and keep them in the acting user's History,
 * then save them to an Assets folder. Generation is charged to the acting
 * user's AI allowance.
 *
 * @routing Use when making pictures the user keeps in Studio History or saving them to their Studio Assets folder; not a one-off image to post in a message (`macro.images`).
 */
export class StudioNamespace {
  constructor(private readonly client: QuewdClient) {}

  /**
   * Make a picture with Studio's image tool and add it to History. Takes
   * several seconds and is charged to the acting user's AI allowance.
   *
   * @example
   * const shot = await macro.studio.generateImage({
   *   prompt: 'A product shot of a blue mug on white',
   *   aspectRatio: 'portrait',
   * });
   *
   * @write
   */
  async generateImage(options: StudioImageOptions): Promise<StudioGeneration> {
    const made = await this.client.cognition.studioGenerateImage({
      body: {
        prompt: options.prompt,
        aspectRatio: options.aspectRatio ?? null,
        referenceImages: (options.referenceImages ?? []).map(toImageReference),
      },
    });
    // Made and charged, but History was not written: record it once rather
    // than lose the image (no new charge).
    const pending = notRecorded(made.error);
    const body = pending
      ? await recordHistory(this.client, pending)
      : unwrap(made);
    return StudioGeneration.fromBody(this.client, body);
  }

  /**
   * The acting user's Studio History, newest first, auto-paginated;
   * `maxItems` caps the total.
   *
   * @example
   * for await (const item of macro.studio.history({ tool: 'image', maxItems: 20 })) {
   *   console.log(item.prompt, item.url);
   * }
   *
   * @readonly
   */
  history(options?: StudioHistoryOptions): AsyncGenerator<StudioGeneration> {
    return iterate(
      'studio.history',
      options,
      { tool: true, pageSize: true },
      () =>
        paginate<StudioGeneration, HistoryCursor>(async (cursor) => {
          const page = unwrap(
            await this.client.cognition.studioHistory({
              query: {
                tool: options?.tool,
                limit: options?.pageSize,
                ...cursor,
              },
            }),
          );
          const last = page.generations.at(-1);
          return {
            items: page.generations.map((row) =>
              StudioGeneration.fromBody(this.client, row),
            ),
            nextCursor:
              page.hasMore && last
                ? { beforeCreatedAt: last.createdAt, beforeId: last.id }
                : undefined,
          };
        }),
    );
  }

  /**
   * A handle to a History item by id, such as one saved from an earlier
   * {@link history} call, to link it to an Assets document or delete it.
   */
  byId(id: string): StudioGeneration {
    return StudioGeneration.byId(this.client, id);
  }

  /**
   * The Assets folder Studio saves into, or undefined before one is set.
   *
   * @readonly
   */
  async assetsFolder(): Promise<Project | undefined> {
    const { folderId } = unwrap(
      await this.client.cognition.studioGetAssetsFolder(),
    );
    return folderId ? Project.byId(this.client, folderId) : undefined;
  }

  /**
   * Set the Assets folder Studio saves into. The first folder saved is kept:
   * if one is already set, that folder is returned unchanged. Call
   * {@link clearAssetsFolder} first to move to another folder.
   *
   * @write
   */
  async setAssetsFolder(folder: Project): Promise<Project> {
    const { folderId } = unwrap(
      await this.client.cognition.studioPutAssetsFolder({
        body: { folderId: folder.id },
      }),
    );
    return folderId && folderId !== folder.id
      ? Project.byId(this.client, folderId)
      : folder;
  }

  /**
   * Forget `folder` as Studio's Assets folder, for example after it was
   * deleted. Does nothing when another folder is set. The folder itself is
   * not touched.
   *
   * @write
   */
  async clearAssetsFolder(folder: Project): Promise<void> {
    unwrap(
      await this.client.cognition.studioClearAssetsFolder({
        body: { folderId: folder.id },
      }),
    );
  }
}
