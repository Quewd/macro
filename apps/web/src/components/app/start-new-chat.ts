import { openAgentComposer } from '@app/features/agents-view/primitives/open-composer';
import { runHomeNewChat } from '@app/features/home/primitives/home-new-chat';
import type { SplitManager } from '@components/app/split-layout/layoutManager';

/**
 * New chat, wherever it is asked for: Home keeps the new chat beside its
 * list (closing the open one); elsewhere the new-chat composer opens.
 */
export function startNewChat(
  layout: Pick<SplitManager, 'openWithSplit'> & {
    activeSplitId: () => string | undefined;
  },
  preferNewSplit = false
) {
  if (!preferNewSplit && runHomeNewChat(layout.activeSplitId())) return;
  openAgentComposer(layout, preferNewSplit);
}
