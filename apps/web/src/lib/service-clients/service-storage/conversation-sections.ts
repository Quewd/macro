import type { dssFetch } from './client';

/** What the server holds for the caller: an opaque document and its version. */
export type ConversationSectionsResponse = {
  document: unknown | null;
  version: number;
};

/** The caller's conversation sidebar sections, one document per user. */
export function createConversationSectionsClient(fetch: typeof dssFetch) {
  return {
    async get() {
      return await fetch<ConversationSectionsResponse>(
        '/conversation-sections'
      );
    },
    /** Overwrites only if the stored version is still `baseVersion` (409 otherwise). */
    async put(document: unknown, baseVersion: number) {
      return await fetch<{ version: number }>('/conversation-sections', {
        method: 'PUT',
        body: JSON.stringify({ document, baseVersion }),
      });
    },
  };
}
