import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { isNativeMobilePlatform } from '@core/mobile/isNativeMobilePlatform';
import { hasLoginCookie } from '@core/util/cookies';
import { isDesktopPlatform } from '@core/util/platform';
import { signInPathForCurrentPage } from '@core/util/sign-in-path';
import { useLocation, useNavigate } from '@solidjs/router';
import { onMount } from 'solid-js';
import { ExplorePanel } from './views/explore-panel';

/**
 * Signed out on the web, Explore is quewd.com's public front door at the
 * root; the desktop and phone apps keep sign-in. The query goes along, so an
 * invite or referral link still reaches welcome. Someone signed in whose
 * session is still renewing reads as signed out for a moment: they keep this
 * page as the one to return to.
 */
export function OpenPublicExplore() {
  const navigate = useNavigate();
  const location = useLocation();
  onMount(() =>
    navigate(
      hasLoginCookie() ? signInPathForCurrentPage() : `/${location.search}`,
      { replace: true }
    )
  );
  return null;
}

/** Explore as a full-width destination. */
export const ExploreRouteView = withAuth(
  () => {
    const panel = useSplitPanelOrThrow();
    onMount(() => panel.handle.setDisplayName(t('nav.explore')));
    return <ExplorePanel />;
  },
  undefined,
  isDesktopPlatform() || isNativeMobilePlatform()
    ? undefined
    : OpenPublicExplore
);
