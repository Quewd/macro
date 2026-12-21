import {
  DCS_COMPLETIONS_READY,
  dcsCompletion,
} from '@service-cognition/client';
import { type Accessor, createEffect, createSignal, onCleanup } from 'solid-js';
import {
  applyAssignments,
  ORGANIZE_BATCH,
  type OrganizeCandidate,
  organizeCandidates,
  organizePrompt,
  parseOrganizeReply,
  type SectionsDocument,
} from '../core/conversation-sections';
import type { AgentConversationEntity } from '../core/recent-conversations';
import type { ConversationSections } from '../queries/conversation-sections';

/** After a failed attempt, wait this long before reading the same threads again. */
const RETRY_AFTER_MS = 60_000;

/** One cheap model call over a batch of titles; undefined when it fails. */
async function askModel(
  doc: SectionsDocument,
  batch: readonly OrganizeCandidate[]
) {
  const completion = await dcsCompletion({
    model: 'gpt-4o-mini',
    messages: [{ role: 'user', content: organizePrompt(doc, batch) }],
    max_tokens: 1200,
    temperature: 0,
  });
  if (completion.isErr()) return undefined;
  const assignments = parseOrganizeReply(
    completion.value.choices[0]?.message?.content ?? '',
    batch
  );
  // An unreadable answer is a failure, so the threads are asked about again.
  return assignments.length ? assignments : undefined;
}

/**
 * Files new and retitled conversations into the user's sections, and once over
 * everything they already have. A filing is only a suggestion the user can undo;
 * threads the user placed are never touched.
 */
export function createAutoOrganize(options: {
  sections: ConversationSections;
  conversations: Accessor<readonly AgentConversationEntity[]>;
  enabled: Accessor<boolean>;
}) {
  let running = false;
  let waitUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const [retry, setRetry] = createSignal(0);
  onCleanup(() => clearTimeout(timer));

  createEffect(() => {
    retry();
    if (!DCS_COMPLETIONS_READY) return;
    if (!options.enabled() || !options.sections.loaded()) return;
    const doc = options.sections.doc();
    const batch = organizeCandidates(options.conversations(), doc).slice(
      0,
      ORGANIZE_BATCH
    );
    if (!batch.length || running) return;
    const wait = waitUntil - Date.now();
    if (wait > 0) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        waitUntil = 0;
        setRetry((count) => count + 1);
      }, wait);
      return;
    }
    running = true;
    void askModel(doc, batch).then((assignments) => {
      running = false;
      if (!assignments) {
        waitUntil = Date.now() + RETRY_AFTER_MS;
        setRetry((count) => count + 1);
        return;
      }
      options.sections.update((current) =>
        applyAssignments(current, batch, assignments)
      );
    });
  });
}
