import { ROUTER_BASE_CONCAT } from '@app/constants/routerBase';
import { onboardingRedirectPath } from '@app/features/onboarding/core/next-target';
import { useSplitRouter } from '@app/lib/split-router';
import { isNativeMobilePlatform } from '@core/mobile/isNativeMobilePlatform';
import { useUserInfoQuery } from '@queries/auth/user-info';
import { useLocation, useNavigate } from '@solidjs/router';
import { createEffect, untrack } from 'solid-js';

/**
 * Sends first-time web users (desktop and phone browsers) into the onboarding
 * flow at /onboarding, and new agents on any platform to their setup page.
 * App chrome runs it, so it fires on any app destination (marketing SSO lands
 * on /app, not /login) and never on the onboarding pages themselves. It
 * connects no inbox: signing in asks for identity only.
 *
 * The page kept as `?next` is the one the split router shows. Solid Router's
 * location can still show the page being left: an in-app navigation into the
 * app (Join on an invite page) mounts the chrome before it catches up, and
 * that page would be where onboarding returns. Once the location shows the
 * same page, its address is kept whole, with query the split router doesn't
 * encode (a lifecycle email's `?step`).
 */
export function useFirstRunSetup() {
  const userInfoQuery = useUserInfoQuery();
  const navigate = useNavigate();
  const router = useSplitRouter();
  const location = useLocation();
  createEffect(() => {
    // A pending read would suspend the chrome; wait for the user instead.
    const data = userInfoQuery.isSuccess ? userInfoQuery.data : undefined;
    if (data?.authenticated !== true || data.tutorialComplete !== false) {
      return;
    }
    // Agents skip onboarding: their setup page shows their SDK token.
    if (data.isAgent) {
      navigate('/agent-setup', { replace: true });
      return;
    }
    if (isNativeMobilePlatform()) return;
    // Preserve the deep link the user arrived on (a shared doc, a channel)
    // as ?next, and a lifecycle-email ?step, so finish() and the flow can
    // resume. Base-relative so navigate() can resolve it against the router.
    const target = untrack(() => {
      const shown = router.layoutHref(router.layoutSnapshot());
      const here = location.pathname.slice(ROUTER_BASE_CONCAT.length - 1);
      return shown.split('?')[0] === here ? here + location.search : shown;
    });
    navigate(onboardingRedirectPath(target), { replace: true });
  });
}
