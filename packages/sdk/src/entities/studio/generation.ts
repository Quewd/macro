import type {
  StudioGeneration as StudioGenerationBody,
  StudioMediaType,
} from '../../../generated/cognition/types.gen';
import { unwrap } from '../../utils';
import type { QuewdClient } from '../../utils/client';
import { Document } from '../documents/document';
import { StaticImage } from '../images/image';

export type { StudioMediaType };

/**
 * One item in the acting user's Studio History: a picture, clip or sound
 * made with a Studio tool. Get one from `macro.studio.generateImage()` or
 * `macro.studio.history()`; those carry its details. A handle from
 * {@link StudioGeneration.byId} carries only its id.
 */
export class StudioGeneration {
  /** @internal Built from a Studio response, or from an id alone. */
  constructor(
    private readonly client: QuewdClient,
    /** Generation id. */
    readonly id: string,
    private readonly body?: StudioGenerationBody,
  ) {}

  /** @internal Built from a Studio response. */
  static fromBody(
    client: QuewdClient,
    body: StudioGenerationBody,
  ): StudioGeneration {
    return new StudioGeneration(client, body.id, body);
  }

  /**
   * A handle to a History item by id, such as one saved from an earlier
   * `history()` call, to link or delete it.
   */
  static byId(client: QuewdClient, id: string): StudioGeneration {
    return new StudioGeneration(client, id);
  }

  /** The Studio tool that made it, e.g. `image`. */
  get tool(): string | undefined {
    return this.body?.tool;
  }

  /** Picture, clip or sound. */
  get mediaType(): StudioMediaType | undefined {
    return this.body?.mediaType;
  }

  /** The model that made it, e.g. `nano-banana`. */
  get model(): string | undefined {
    return this.body?.model;
  }

  /** The prompt as written. */
  get prompt(): string | undefined {
    return this.body?.prompt;
  }

  /** Shape as `width:height`, e.g. `3:4`, when one was asked for. */
  get aspectRatio(): string | undefined {
    return this.body?.aspectRatio ?? undefined;
  }

  /** Permanent URL of the media. */
  get url(): string | undefined {
    return this.body?.url;
  }

  /** When it was made. */
  get createdAt(): Date | undefined {
    return this.body ? new Date(this.body.createdAt) : undefined;
  }

  /**
   * The stored image, reusable as a reference in `generateImage` or
   * attachable to a message; undefined for media that is not a static file.
   */
  get image(): StaticImage | undefined {
    const id = this.body?.staticFileId;
    if (!this.body || !id) return undefined;
    const size =
      this.body.width != null && this.body.height != null
        ? { width: this.body.width, height: this.body.height }
        : undefined;
    return StaticImage.byId(this.client, id, size);
  }

  /** Its copy in Assets, once saved there. */
  get document(): Document | undefined {
    const id = this.body?.documentId;
    return id ? Document.byId(this.client, id) : undefined;
  }

  /**
   * Record that this generation was saved to Assets as `document`, so
   * History shows it as saved. Returns the updated generation.
   *
   * @write
   */
  async linkDocument(document: Document): Promise<StudioGeneration> {
    const body = unwrap(
      await this.client.cognition.studioLinkDocument({
        path: { id: this.id },
        body: { documentId: document.id },
      }),
    );
    return StudioGeneration.fromBody(this.client, body);
  }

  /**
   * Copy this generation into the Studio folder in Assets, on the server.
   * Safe to repeat: one already saved is returned as it is. Returns the
   * updated generation.
   *
   * @write
   */
  async saveToAssets(): Promise<StudioGeneration> {
    const body = unwrap(
      await this.client.cognition.studioSaveToAssets({
        path: { id: this.id },
      }),
    );
    return StudioGeneration.fromBody(this.client, body);
  }

  /**
   * Remove this generation from Studio History. A copy saved to Assets is
   * kept.
   *
   * @destructive
   */
  async delete(): Promise<void> {
    unwrap(
      await this.client.cognition.studioDeleteGeneration({
        path: { id: this.id },
      }),
    );
  }

  /** Serialize the generation without its client. */
  toJSON() {
    return {
      id: this.id,
      tool: this.tool,
      mediaType: this.mediaType,
      model: this.model,
      prompt: this.prompt,
      aspectRatio: this.aspectRatio,
      url: this.url,
      createdAt: this.body?.createdAt,
      image: this.image?.toJSON(),
      documentId: this.body?.documentId ?? undefined,
    };
  }
}
