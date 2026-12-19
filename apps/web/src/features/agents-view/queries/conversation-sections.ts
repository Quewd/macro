import { useUserId } from '@core/context/user';
import { createQueryKeys } from '@lukemorales/query-key-factory';
import { queryClient } from '@queries/client';
import { storageServiceClient } from '@service-storage/client';
import { queryOptions, useQuery } from '@tanstack/solid-query';
import { type Accessor, createMemo } from 'solid-js';
import {
  EMPTY_SECTIONS,
  parseSectionsDocument,
  type SectionsDocument,
} from '../core/conversation-sections';
import { createSectionsSync, type SectionsState } from '../core/sections-sync';

export const conversationSectionKeys = createQueryKeys(
  'conversation-sections',
  {
    mine: (userId: string | undefined) => [userId ?? 'signed-out'],
  }
);

async function loadSections(): Promise<SectionsState | undefined> {
  const result = await storageServiceClient.conversationSections.get();
  if (result.isErr()) return undefined;
  const { document, version } = result.value;
  return {
    doc: document === null ? EMPTY_SECTIONS : parseSectionsDocument(document),
    version,
  };
}

function sectionsQueryOptions(userId: string | undefined) {
  return queryOptions({
    queryKey: conversationSectionKeys.mine(userId).queryKey,
    enabled: Boolean(userId),
    queryFn: async () => {
      const state = await loadSections();
      if (!state) throw new Error('Could not load conversation sections');
      return state;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  });
}

const engines = new Map<string, ReturnType<typeof createSectionsSync>>();

/** One engine per signed-in user, so edits from any component share one queue. */
function engineFor(userId: string) {
  const existing = engines.get(userId);
  if (existing) return existing;
  const key = conversationSectionKeys.mine(userId).queryKey;
  const engine = createSectionsSync({
    read: () => queryClient.getQueryData<SectionsState>(key),
    write: (state) => queryClient.setQueryData(key, state),
    load: loadSections,
    save: async (doc, baseVersion) => {
      const result = await storageServiceClient.conversationSections.put(
        doc,
        baseVersion
      );
      if (result.isOk())
        return { kind: 'saved', version: result.value.version };
      return result.error.some((error) => error.code === 'CONFLICT')
        ? { kind: 'conflict' }
        : { kind: 'failed' };
    },
  });
  engines.set(userId, engine);
  return engine;
}

export type ConversationSections = {
  /** The user's sections; empty until loaded. */
  doc: Accessor<SectionsDocument>;
  loaded: Accessor<boolean>;
  /** Change the sections; shown now, saved in the background. */
  update: (edit: (doc: SectionsDocument) => SectionsDocument) => void;
};

export function useConversationSections(): ConversationSections {
  const userId = useUserId();
  const query = useQuery(() => sectionsQueryOptions(userId()));
  const doc = createMemo(() => query.data?.doc ?? EMPTY_SECTIONS);
  return {
    doc,
    loaded: () => query.data !== undefined,
    update: (edit) => {
      const id = userId();
      if (id) engineFor(id).update(edit);
    },
  };
}
