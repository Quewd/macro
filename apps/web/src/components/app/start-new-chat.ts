import { navigationPanel } from '@app/components/view-shell/navigation-panel';
import { openAgentComposer } from '@app/features/agents-view/primitives/open-composer';
import { runHomeNewChat } from '@app/features/home/primitives/home-new-chat';
import type { SplitManager } from '@components/app/split-layout/layoutManager';

/**
 * New chat, wherever it is asked for: Home starts it beside the side panel
 * (closing the open one), from Home itself or from any other page. Without
 * the panel, or in a new split, the new-chat composer opens.
 */
export function startNewChat(
  layout: Pick<SplitManager, 'openWithSplit'> & {
    activeSplitId: () => string | undefined;
  },
  preferNewSplit = false
) {
  if (!preferNewSplit && runHomeNewChat(layout.activeSplitId())) return;
  if (!preferNewSplit && navigationPanel.isMounted()) {
    navigationPanel.clearPendingRow();
    layout.openWithSplit(
      { type: 'component', id: 'home' },
      { mergeHistory: false }
    );
    return;
  }
  openAgentComposer(layout, preferNewSplit);
}
