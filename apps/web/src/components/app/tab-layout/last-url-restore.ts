import { useFeatureFlag } from '@app/lib/analytics/posthog';
import { defaultPage } from '@components/app/sidebar-next/default-page';
import { enableDesktopTabs } from '@core/constant/featureFlags';
import { useUserId } from '@core/context/user';
import { debouncedDependent } from '@core/util/debounce';
import { fireAndForget } from '@core/util/fireAndForget';
import { isDesktopPlatform } from '@core/util/platform';
import { useLocation, useNavigate } from '@solidjs/router';
import { listen } from '@tauri-apps/api/event';
import { createEffect, on, onCleanup, untrack } from 'solid-js';
import { desktopTabsSupported } from './DesktopTabsController';
import { readLastUrl, writeLastUrl } from './tab-persistence';

/** How long the URL settles before it is saved. */
export const SAVE_DEBOUNCE_MS = 500;
/**
 * How long a launch waits for a deep link (`flush_launch_deep_link`) before
 * reopening the last page: a link the person clicked wins.
 */
export const DEEP_LINK_GRACE_MS = 400;

/** Sign-in, sign-up, and onboarding pages: never reopened, never saved. */
const AUTH_OR_ONBOARDING =
  /^\/(login|logout|signup|sign-up|welcome|onboarding|auth|oauth|invite|join|mobile-auth)(\/|$)/;

function pathOf(url: string): string {
  const path = url.split(/[?#]/, 1)[0] ?? '';
  // Saved URLs are router paths; tolerate one carrying the `/app` base.
  const unbased = path.replace(/^\/app(?=\/|$)/, '');
  return unbased === '' ? '/' : unbased;
}

/** Whether `url` is a page worth reopening at launch. */
export function isRestorableUrl(url: string): boolean {
  if (!url.startsWith('/')) return false;
  const path = pathOf(url);
  if (path === '/') return false;
  return !AUTH_OR_ONBOARDING.test(path);
}

export type LastUrlRestoreInput = {
  /** The desktop app (`isDesktopPlatform()`); the web never reopens. */
  isDesktop: boolean;
  /** Desktop tabs restore their own layout. */
  tabsEnabled: boolean;
  /** A launch deep link arrived, or the app already left its first page. */
  deepLinkDelivered: boolean;
  /** The page showing now (router path, may carry a query). */
  currentUrl: string;
  /** Where the app opens by default (`defaultPage().href`). */
  defaultUrl: string;
  /** The saved last page, if any. */
  saved: string | undefined;
};

/** The page to reopen at launch, or `undefined` to stay where the app is. */
export function lastUrlToRestore(
  input: LastUrlRestoreInput
): string | undefined {
  if (!input.isDesktop || input.tabsEnabled || input.deepLinkDelivered) return;
  const saved = input.saved;
  if (!saved || !isRestorableUrl(saved)) return;
  const current = pathOf(input.currentUrl);
  const onDefault = current === '/' || current === pathOf(input.defaultUrl);
  if (!onDefault) return;
  if (saved === input.currentUrl) return;
  return saved;
}

/** One restore per app run: a later sign-in or remount keeps its place. */
let restoreAttempted = false;

/** Test hook: lets a new test run the launch restore again. */
export function resetLastUrlRestoreForTest() {
  restoreAttempted = false;
}

/**
 * The desktop app with tabs off: saves the page the person is on (500 ms
 * after it settles) and, at launch on the default page with no deep link,
 * reopens the saved page once. Does nothing on the web.
 */
export function useLastUrlRestore() {
  if (!isDesktopPlatform()) return;

  const location = useLocation();
  const navigate = useNavigate();
  const userId = useUserId();
  const tabsFlag = useFeatureFlag(enableDesktopTabs);
  const tabsEnabled = () => desktopTabsSupported() && tabsFlag().enabled;

  let deepLinkSeen = false;
  const unlisten = listen('navigate', () => {
    deepLinkSeen = true;
  });
  onCleanup(() =>
    fireAndForget(
      unlisten.then(
        (fn) => fn(),
        () => {}
      ),
      'last-url-restore'
    )
  );

  const href = () => `${location.pathname}${location.search}${location.hash}`;

  createEffect(
    on(userId, (uid) => {
      if (!uid || restoreAttempted) return;
      restoreAttempted = true;
      // Read before this run's saves overwrite it with the launch page.
      const saved = readLastUrl(uid);
      const launchUrl = untrack(href);
      const timer = setTimeout(() => {
        const currentUrl = untrack(href);
        const target = lastUrlToRestore({
          isDesktop: true,
          tabsEnabled: untrack(tabsEnabled),
          deepLinkDelivered: deepLinkSeen || currentUrl !== launchUrl,
          currentUrl,
          defaultUrl: defaultPage().href,
          saved,
        });
        if (target) navigate(target, { replace: true });
      }, DEEP_LINK_GRACE_MS);
      onCleanup(() => clearTimeout(timer));
    })
  );

  const settledHref = debouncedDependent(href, SAVE_DEBOUNCE_MS);
  createEffect(() => {
    const uid = userId();
    const url = settledHref();
    if (!uid || tabsEnabled() || !isRestorableUrl(url)) return;
    writeLastUrl(uid, url);
  });
}
