/**
 * Studio's endpoints on the cognition service (`studio_generations` crate).
 * Every call is the signed-in person's own History; the server scopes each
 * query to them.
 */
import { SERVER_HOSTS } from '@core/constant/servers';
import { fetchWithToken } from '@core/util/fetchWithToken';
import type { ObjectLike, ResultError } from '@core/util/result';
import { err } from 'neverthrow';
import { z } from 'zod';
import {
  type GenerateFailure,
  generateFailureFor,
  HISTORY_PAGE_SCHEMA,
  HISTORY_PAGE_SIZE,
  type HistoryCursor,
  PENDING_RECORD_SCHEMA,
  type PendingRecord,
  STUDIO_GENERATION_SCHEMA,
  serverAspect,
} from '../core/history';
import type { StudioAspect } from '../core/tools';

const host = () => SERVER_HOSTS['cognition-service'];

/** The code a failed generation carries, one per {@link GenerateFailure}. */
export type GenerateErrorCode = `STUDIO_${GenerateFailure}`;

/**
 * A failed generation; `record` is set when the image was made but its
 * History row was not written, so sending it to `record` keeps the image.
 */
export type GenerateError = ResultError<GenerateErrorCode> & {
  record?: PendingRecord;
};

const NOT_RECORDED_SCHEMA = z.object({
  code: z.literal('history_unavailable'),
  record: PENDING_RECORD_SCHEMA,
});

const generateError = async (response: Response): Promise<GenerateError> => {
  if (response.status === 503) {
    const body = await response.json().catch(() => undefined);
    const notRecorded = NOT_RECORDED_SCHEMA.safeParse(body);
    if (notRecorded.success) {
      return {
        code: 'STUDIO_notRecorded',
        message: 'The image was made but not saved to Studio History',
        record: notRecorded.data.record,
      };
    }
  }
  return {
    code: `STUDIO_${generateFailureFor(response.status)}`,
    message: `Studio generation failed with ${response.status}`,
  };
};

export type ImageRequest = {
  prompt: string;
  aspect: StudioAspect;
  /** Static file ids of earlier generations, in prompt order. */
  references: string[];
};

export const studioClient = {
  async history(tool: string, before: HistoryCursor | undefined) {
    const params = new URLSearchParams({
      tool,
      limit: String(HISTORY_PAGE_SIZE),
    });
    if (before) {
      params.set('beforeCreatedAt', before.createdAt);
      params.set('beforeId', before.id);
    }
    const result = await fetchWithToken<ObjectLike>(
      `${host()}/studio/generations?${params}`,
      { method: 'GET' }
    );
    return result.map((body) => HISTORY_PAGE_SCHEMA.parse(body));
  },

  async generateImage(request: ImageRequest) {
    let notRecorded: PendingRecord | undefined;
    const result = await fetchWithToken<ObjectLike, GenerateErrorCode>(
      `${host()}/studio/generations/image`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: request.prompt,
          aspectRatio: serverAspect(request.aspect),
          referenceImages: request.references.map((id) => ({
            type: 'staticFile',
            id,
          })),
        }),
        // A generation is paid for: never sent twice by a retry.
        retry: { maxTries: 1 },
        errorResponseHandler: async (response) => {
          const error = await generateError(response);
          notRecorded = error.record;
          return error;
        },
      }
    );
    if (result.isErr() && notRecorded) {
      // Made and paid for: write its History row now rather than lose it.
      const pending = notRecorded;
      const recorded = await studioClient.record(pending);
      if (recorded.isOk()) return recorded;
      return err(result.error.map((error) => ({ ...error, record: pending })));
    }
    return result.map((body) => STUDIO_GENERATION_SCHEMA.parse(body));
  },

  /**
   * Write the History row of an image that was made but not recorded. Safe to
   * repeat: a row already written is answered as it is.
   */
  async record(pending: PendingRecord) {
    const result = await fetchWithToken<ObjectLike>(
      `${host()}/studio/generations/record`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pending),
      }
    );
    return result.map((body) => STUDIO_GENERATION_SCHEMA.parse(body));
  },

  async linkDocument(id: string, documentId: string) {
    const result = await fetchWithToken<ObjectLike>(
      `${host()}/studio/generations/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentId }),
      }
    );
    return result.map((body) => STUDIO_GENERATION_SCHEMA.parse(body));
  },

  /** Copy a row into the Studio folder in Assets (server-side, once). */
  async saveToAssets(id: string) {
    const result = await fetchWithToken<ObjectLike>(
      `${host()}/studio/generations/${encodeURIComponent(id)}/assets`,
      // Safe to repeat: a row already in Assets is answered as it is.
      { method: 'POST' }
    );
    return result.map((body) => STUDIO_GENERATION_SCHEMA.parse(body));
  },

  async remove(id: string) {
    return await fetchWithToken<ObjectLike>(
      `${host()}/studio/generations/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  },

  async assetsFolder() {
    const result = await fetchWithToken<{ folderId?: string | null }>(
      `${host()}/studio/assets-folder`,
      { method: 'GET' }
    );
    return result.map((body) => body.folderId ?? undefined);
  },

  /** Saves the folder unless one is saved already; answers the folder kept. */
  async setAssetsFolder(folderId: string) {
    const result = await fetchWithToken<{ folderId?: string | null }>(
      `${host()}/studio/assets-folder`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId }),
      }
    );
    return result.map((body) => body.folderId ?? folderId);
  },

  /** Forget the saved folder (deleted in Assets), only while it is `folderId`. */
  async clearAssetsFolder(folderId: string) {
    return await fetchWithToken<ObjectLike>(`${host()}/studio/assets-folder`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderId }),
    });
  },
};
