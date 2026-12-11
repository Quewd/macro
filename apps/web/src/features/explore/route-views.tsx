import { openChatWithInputReplacingSplit } from '@app/features/chat/ChatWithAgentButton';
import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { SplitPanel } from '@components/app/split-panel';
import { fireAndForget } from '@core/util/fireAndForget';
import { onMount } from 'solid-js';
import { ExploreView } from './views/explore-home';

/** Explore as a full-width destination; its Ask prompts open a Q chat in this split. */
export const ExploreRouteView = withAuth(() => {
  const panel = useSplitPanelOrThrow();
  onMount(() => panel.handle.setDisplayName(t('nav.explore')));
  const ask = (input: string) =>
    fireAndForget(
      openChatWithInputReplacingSplit(input, panel.handle),
      'explore-ask-q'
    );
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <ExploreView onAsk={ask} />
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
});
