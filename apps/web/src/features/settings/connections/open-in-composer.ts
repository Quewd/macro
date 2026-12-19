import { startPendingSession } from '@app/features/block-agent/context/pending-session';
import { globalSplitManager } from '@app/signal/splitLayout';

/**
 * Puts `text` in a new iQ chat's composer, unsent, and opens that chat. The
 * user reads it and presses send.
 */
export function openInComposer(text: string, userId: string | undefined): void {
  if (!userId) return;
  const session = startPendingSession({
    initialInput: text,
    userId,
    submitSurface: 'prompt_block',
  });
  globalSplitManager()?.openWithSplit(
    { type: 'agent', id: session },
    { preferNewSplit: true }
  );
}
