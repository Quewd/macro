import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { SplitPanel } from '@components/app/split-panel';
import { isNativeMobilePlatform } from '@core/mobile/isNativeMobilePlatform';
import { isDesktopPlatform } from '@core/util/platform';
import { useLocation, useNavigate } from '@solidjs/router';
import { onMount } from 'solid-js';
import { ExploreView } from './views/explore-home';

/**
 * Signed out on the web, Explore is quewd.com's public front door at the
 * root; the desktop and phone apps keep sign-in. The query goes along, so an
 * invite or referral link still reaches welcome.
 */
export function OpenPublicExplore() {
  const navigate = useNavigate();
  const location = useLocation();
  onMount(() => navigate(`/${location.search}`, { replace: true }));
  return null;
}

/** Explore as a full-width destination. */
export const ExploreRouteView = withAuth(
  () => {
    const panel = useSplitPanelOrThrow();
    onMount(() => panel.handle.setDisplayName(t('nav.explore')));
    return (
      <SplitPanel.Root>
        <SplitPanel.Body>
          <ExploreView />
        </SplitPanel.Body>
      </SplitPanel.Root>
    );
  },
  undefined,
  isDesktopPlatform() || isNativeMobilePlatform()
    ? undefined
    : OpenPublicExplore
);
