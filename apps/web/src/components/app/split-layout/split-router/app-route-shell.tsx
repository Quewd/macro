import { useInlinePreviewLayout } from '@app/components/view-shell/use-inline-preview-layout';
import { ROUTER_BASE_CONCAT } from '@app/constants/routerBase';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { isRecord, type PaneId, useSplitRouter } from '@app/lib/split-router';
import { useIsAuthenticated } from '@core/auth';
import { LoadingBlock } from '@core/component/LoadingBlock';
import { hashRoute } from '@core/util/hashRoute';
import { useNavigate } from '@solidjs/router';
import {
  type Component,
  type JSX,
  Match,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import type { SplitContent } from '../layoutManager';
import { useSplitPanelOrThrow } from '../layoutUtils';

export function usePageViewTracking(pageTitle: string) {
  const analytics = useAnalytics();
  onMount(() => {
    analytics.pageView(pageTitle);
    analytics.track('open_view', { viewId: pageTitle });
  });
}

/**
 * Sign-in with the page to return to: `/welcome?next=<this page>`. The path
 * is base-relative so the router resolves it, and sign-in reopens it after.
 */
export function signInPathForCurrentPage(
  location: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location
): string {
  const base = ROUTER_BASE_CONCAT.slice(0, -1);
  const path = location.pathname.startsWith(`${base}/`)
    ? location.pathname.slice(base.length)
    : location.pathname;
  const here = hashRoute(location) ?? `${path}${location.search}`;
  return here === '/' || here === ''
    ? '/welcome'
    : `/welcome?next=${encodeURIComponent(here)}`;
}

/** Signed out: leaves for sign-in, keeping this page as `next`. */
function RedirectToSignIn() {
  const navigate = useNavigate();
  onMount(() => navigate(signInPathForCurrentPage(), { replace: true }));
  return <LoadingBlock />;
}

/**
 * Renders `View` once signed in; `Pending`, if given, draws while sign-in is
 * confirmed. A definite signed-out answer goes to sign-in instead of
 * spinning forever, or draws `SignedOut` for a page open to visitors.
 */
export function withAuth<P extends object>(
  View: Component<P>,
  Pending?: Component,
  SignedOut?: Component
): Component<P> {
  return (props) => {
    const authenticated = useIsAuthenticated();
    return (
      <Switch fallback={<LoadingBlock />}>
        <Match when={authenticated()}>
          <View {...props} />
        </Match>
        <Match when={authenticated() === false}>
          {SignedOut ? <SignedOut /> : <RedirectToSignIn />}
        </Match>
        <Match when={Pending && authenticated() === undefined}>
          {Pending && <Pending />}
        </Match>
      </Switch>
    );
  };
}

export function RedirectSplit(props: {
  to: SplitContent;
  mergeHistory?: boolean;
}) {
  const panel = useSplitPanelOrThrow();
  const router = useSplitRouter();
  onMount(() => {
    const metadata = isRecord(props.to.entryMetadata)
      ? props.to.entryMetadata
      : {};
    const pane = panel.handle.id as string as PaneId;
    const savedSearch = isRecord(metadata.search) ? metadata.search : {};
    panel.handle.replace({
      mergeHistory: props.mergeHistory,
      next: {
        ...props.to,
        entryMetadata: {
          ...metadata,
          search: {
            ...router.entry(pane)?.location.search,
            ...savedSearch,
          },
        },
      },
    });
  });
  return null;
}

/** App-only page tracking and detail gating; feature views stay route-agnostic. */
export function AppView(props: {
  id: string;
  children: JSX.Element;
  detailRequested?: () => boolean;
  detailFallback?: JSX.Element;
  detailInlineOnly?: boolean;
}) {
  usePageViewTracking(props.id);
  const inlinePreviewLayout = useInlinePreviewLayout();
  const detailUnsupported = () =>
    Boolean(
      props.detailInlineOnly &&
        props.detailRequested?.() &&
        !inlinePreviewLayout()
    );
  return (
    <Show when={!detailUnsupported()} fallback={props.detailFallback}>
      {props.children}
    </Show>
  );
}
