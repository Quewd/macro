import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { SplitPanel } from '@components/app/split-panel';
import { onMount } from 'solid-js';
import { ExploreView } from './views/explore-home';

/** Explore as a full-width destination. */
export const ExploreRouteView = withAuth(() => {
  const panel = useSplitPanelOrThrow();
  onMount(() => panel.handle.setDisplayName(t('nav.explore')));
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <ExploreView />
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
});
