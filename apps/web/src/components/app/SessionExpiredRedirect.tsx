import { ROUTER_BASE, toBaseRelative } from '@app/constants/routerBase';
import { reloadApp } from '@app/observability/reload';
import { clearLocalAuthSession } from '@core/auth/logout';
import {
  isSessionRejected,
  onSessionRejected,
} from '@core/auth/session-refresh';
import { isNativeMobilePlatform } from '@core/mobile/isNativeMobilePlatform';
import { hasLoginCookie } from '@core/util/cookies';
import { confirmSessionExpired } from '@core/util/fetchWithToken';
import { hashRoute } from '@core/util/hashRoute';
import { beginPageUnload } from '@core/util/pageUnloading';
import { isTauri } from '@core/util/platform';
import { thrownResultErrorHasCode } from '@core/util/result';
import { signInPathForCurrentPage } from '@core/util/sign-in-path';
import { authKeys, invalidateUserInfo } from '@queries/auth/user-info';
import { queryClient } from '@queries/client';
import { Navigate, useLocation, useNavigate } from '@solidjs/router';
import {
  createResource,
  createSignal,
  type JSX,
  onCleanup,
  Show,
} from 'solid-js';

export function getCurrentQueryString(routerSearch: string) {
  const params = new URLSearchParams(
    isNativeMobilePlatform() ? routerSearch : window.location.search
  );
  return params.toString().length > 0 ? `?${params.toString()}` : '';
}

function currentPage(): string {
  return (
    hashRoute(window.location) ??
    `${toBaseRelative(window.location.pathname)}${window.location.search}`
  );
}

/**
 * Watches a signed-in app for the moment the server rejects its session, which
 * any request can discover, and sends it to sign in. The cached user info
 * would otherwise keep the page open with every request failing. Draws
 * `signedOut` for a visitor who never signed in here.
 */
export function SessionExpiry(props: {
  isAuthenticated: boolean | undefined;
  signedOut: JSX.Element;
}) {
  const [rejected, setRejected] = createSignal(
    hasLoginCookie() && isSessionRejected()
  );
  onCleanup(
    onSessionRejected(() => {
      if (hasLoginCookie()) setRejected(true);
    })
  );
  return (
    <Show when={props.isAuthenticated === false || rejected()}>
      <Show when={hasLoginCookie()} fallback={props.signedOut}>
        <SessionExpiredRedirect onAlive={() => setRejected(false)} />
      </Show>
    </Show>
  );
}

/**
 * Sends a session the server rejected to a newly loaded /welcome, after
 * confirming it with a fresh refresh; the base path and the app chrome render
 * it on a stale login. Signing in returns to the page it was shown on.
 */
export function SessionExpiredRedirect(props: { onAlive?: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  // Read now: the page can leave for /welcome while this confirms.
  const page = currentPage();
  const signIn = signInPathForCurrentPage();
  const welcome = () => {
    // The page already left for sign-in, with the page it was on.
    if (page.startsWith('/welcome')) return page;
    // The base path has no page to return to, only a query to carry over.
    if (/^\/?(\?|$)/.test(page)) {
      return `/welcome${getCurrentQueryString(location.search)}`;
    }
    return signIn;
  };
  // The UNAUTHORIZED that got us here can come from a latched refresh failure
  // without the server ever being consulted, so confirm with a fresh refresh
  // before destroying local session state. If the session turns out to be
  // alive, refetch user-info instead and only treat a repeat 401 as real.
  const [expired] = createResource(async () => {
    if (!(await confirmSessionExpired())) {
      await invalidateUserInfo();
      const stillUnauthorized = thrownResultErrorHasCode(
        queryClient.getQueryState(authKeys.userInfo.queryKey)?.error,
        'UNAUTHORIZED'
      );
      if (!stillUnauthorized) {
        props.onAlive?.();
        return false;
      }
    }
    const destination = welcome();
    await clearLocalAuthSession('session-expired').catch((error) => {
      console.error('Failed to clear local auth session', error);
    });
    // End this document, as sign-out does: the cleared email draft session
    // can never reopen in it, so signing back in here would leave email
    // locked. The clear can unmount this component, so this cannot wait for
    // an effect. A phone sheet's deferred Back would cancel the navigation.
    beginPageUnload();
    if (isTauri()) {
      navigate(destination, { replace: true });
      reloadApp('logout');
    } else {
      window.location.replace(`${ROUTER_BASE}${destination}`);
    }
    return true;
  });

  return (
    <Show when={expired()}>
      <Navigate href={welcome()} />
    </Show>
  );
}
