import { ViewSidebar } from '@app/components/view-shell';
import { navigationPanel } from '@app/components/view-shell/navigation-panel';
import { isAgentsWorkspaceRoute } from '@app/features/agents-view/core/route';
import { NextMeetingBadgePill } from '@app/features/meetings/components/next-meeting-badge-pill';
import { unreadLabel } from '@app/features/notifications-inbox/core/inbox-unread';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { t } from '@app/lib/i18n';
import { useSplitRouter } from '@app/lib/split-router';
import { globalSplitManager } from '@app/signal/splitLayout';
import { isGoToLeaderActive } from '@components/app/app-sidebar/go-to-leader';
import {
  navigateToSidebarView,
  SidebarOpenInSplitMenu,
  sidebarContent,
} from '@components/app/app-sidebar/sidebar';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { MenuItem, MenuSeparator } from '@core/component/ContextMenu';
import { fireAndForget } from '@core/util/fireAndForget';
import PhoneCallIcon from '@icon/system/fill/phone-call-fill.svg';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { Button, cn, Hotkey } from '@ui';
import { Show } from 'solid-js';
import { unreadDescription } from '../unread-description';
import { NavGlyph } from './nav-glyph';
import { SIDEBAR_NEXT_NAV_ITEMS, type SidebarNextNavItem } from './nav-items';
import { isNavBell, navSectionForRailId, navSectionOf } from './nav-map';
import { QuewdRowName, QuewdWordmark } from './quewd-icons';
import { useSidebarPrefs } from './use-sidebar-prefs';

async function returnAfter(cancelled: Promise<unknown>, then: () => void) {
  await cancelled;
  then();
}

export type ListNavProps = {
  item: SidebarNextNavItem;
  unread?: boolean;
  /** How many unread notifications the section holds, shown in place of the dot. */
  unreadCount?: number;
  activeCall?: boolean;
  /** A short status pill at the row's end, e.g. `Now` or `12m`. */
  badge?: string;
  onContextMenuOpenChange?: (open: boolean) => void;
  /** Shows a drop-down caret at the row's end for the rows under it. */
  tree?: { open: boolean; onToggle: () => void };
  /** Pressing the row again while its page is shown. */
  onReopen?: () => void;
};

/** A destination's name; the assistant and tasks wear their wordmarks. */
function RowName(props: { item: SidebarNextNavItem }) {
  return (
    <Show
      when={props.item.wordmark}
      fallback={<QuewdRowName>{props.item.label}</QuewdRowName>}
    >
      {(word) => (
        <QuewdWordmark
          word={word()}
          class="text-[15px] font-semibold tracking-[-0.007em] text-ink/85"
        />
      )}
    </Show>
  );
}

/**
 * One destination in the side panel: its icon and name, plus the behaviour
 * behind it — active detection, navigation, shift-click into a new split, the
 * open-in-split context menu. After `g` is pressed, the row's end shows the
 * destination key.
 */
export const ListNav = (props: ListNavProps) => {
  const { hideSidebarItem, prefs } = useSidebarPrefs();
  const analytics = useAnalytics();
  const layout = useSplitLayout();
  const router = useSplitRouter();

  const content = () => sidebarContent(props.item.id, props.item.params);
  const preload = () => layout.preloadContent(content());

  // Split content mirrors the router's current entry, including the owning
  // workspace for nested details. Never infer selection from the multi-pane URL.
  const isShown = () => {
    const activeContent = globalSplitManager()?.activeSplit()?.content();
    if (!activeContent) return false;
    const expected = content();
    if (
      props.item.id === 'agents' &&
      activeContent.type === 'component' &&
      isAgentsWorkspaceRoute(activeContent.id)
    )
      return true;
    return (
      activeContent.type === expected.type && activeContent.id === expected.id
    );
  };
  // A section's row stays lit on every page the nav map gives it, unless its
  // page says when (Home's is lit only on the home page, not while iQ's thread is open).
  const isActive = () => {
    const own = navigationPanel.row(props.item.id)?.isActive;
    if (own) return own();
    if (isShown()) return true;
    const activeContent = globalSplitManager()?.activeSplit()?.content();
    if (!activeContent) return false;
    const section = navSectionForRailId(props.item.id);
    const page =
      activeContent.type === 'component'
        ? activeContent.id
        : activeContent.type;
    // A page with its own button on the rail lights that button instead.
    const ownButton =
      (SIDEBAR_NEXT_NAV_ITEMS.some((item) => item.id === page) &&
        !prefs().hidden.has(page)) ||
      isNavBell(page);
    return (
      !ownButton && section !== undefined && navSectionOf(page) === section.id
    );
  };

  const navigate = (event: MouseEvent) => {
    // The row acts on mousedown to beat the focus change, so suppress the
    // default selection/focus behaviour.
    event.preventDefault();
    analytics.track('sidebar_click', { view: props.item.id });

    const split = globalSplitManager()?.activeSplit();
    const selected = isShown();
    // Whether this press interrupts a navigation; then it only cancels it.
    let interrupts = false;
    let cancelled: unknown;
    if (!event.shiftKey) {
      const pane = router.panes().find((pane) => pane.toString() === split?.id);
      interrupts = pane !== undefined && router.pending(pane) !== undefined;
      // A later ordinary press also supersedes a pending Shift-open from this
      // pane. Cancelling preserves the current entry and split-owned state.
      if (pane) cancelled = router.cancelNavigation(pane);
    }
    const open = () =>
      navigateToSidebarView({
        viewId: props.item.id,
        params: props.item.params,
        shiftKey: event.shiftKey,
        openWithSplit: layout.openWithSplit,
        referredFrom: 'sidebar',
      });
    const row = navigationPanel.row(props.item.id);
    if (event.shiftKey) open();
    else if (row) row.open();
    else if (!selected) navigationPanel.openRow(props.item.id, open);
    else if (split && !interrupts) {
      // A second press on the shown view leaves its open item for its list,
      // as the item's Back does; at the list it changes nothing. A deferred
      // cancel would abort the return, so it goes once the cancel has run.
      const returnToList = () => {
        globalSplitManager()?.listReturns.returnToList(split.id);
        props.onReopen?.();
      };
      if (cancelled instanceof Promise) {
        fireAndForget(returnAfter(cancelled, returnToList), 'sidebar-nav');
        cancelled = undefined;
      } else returnToList();
    }
    fireAndForget(cancelled, 'sidebar-nav');
    globalSplitManager()?.returnFocus();
  };

  // A primary press navigates on mousedown. The click that follows is a no-op,
  // but a click with no preceding mousedown still has to navigate: keyboard
  // activation (`detail` is 0 for those), or a trackpad tap whose mousedown
  // never reached us.
  let pressHandled = false;
  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0) return;
    pressHandled = true;
    navigate(event);
  };
  const onClick = (event: MouseEvent) => {
    const handled = pressHandled;
    pressHandled = false;
    if (event.button !== 0) return;
    if (handled && event.detail !== 0) return;
    navigate(event);
  };

  const row = () => (
    <SidebarOpenInSplitMenu
      content={content}
      onOpenChange={props.onContextMenuOpenChange}
      triggerClass="h-(--sidebar-row-height)"
      additionalActions={
        <>
          <MenuSeparator />
          <MenuItem
            text={t('nav.hideFromSidebar')}
            onClick={() => hideSidebarItem(props.item.id)}
          />
        </>
      }
    >
      <Button
        aria-label={props.item.label}
        variant="ghost"
        size="md"
        fullWidth
        class={cn(
          // The same row as the lists below it: the page you are on sits on
          // the raised plate, its icon in Quewd blue.
          'h-(--sidebar-row-height) min-w-0 cursor-default justify-start gap-(--sidebar-label-gap) rounded-[var(--radius-control,10px)] px-(--sidebar-item-inset) text-sm font-normal',
          // Important: the ghost button's own background would win otherwise.
          isActive() ? 'row-plate! text-ink!' : 'hover:row-plate!',
          props.tree && 'pr-9'
        )}
        aria-description={
          [
            props.unread &&
              (unreadDescription(props.unreadCount) ?? t('nav.unreadItems')),
            props.activeCall && t('nav.activeCall'),
            props.badge && t('nav.nextMeeting', { time: props.badge }),
          ]
            .filter(Boolean)
            .join('. ') || undefined
        }
        draggable={false}
        aria-current={isActive() ? 'page' : undefined}
        // An attribute rather than a class-only state, so the styling can be
        // retargeted from CSS and tests can select the active item.
        data-active={isActive() ? '' : undefined}
        data-sidebar-next-item={props.item.id}
        data-unread={props.unread ? '' : undefined}
        data-unread-count={unreadLabel(props.unreadCount)}
        data-active-call={props.activeCall ? '' : undefined}
        data-badge={props.badge}
        onMouseEnter={preload}
        onFocus={preload}
        onMouseDown={onMouseDown}
        onClick={onClick}
      >
        <NavGlyph
          icon={props.item.icon}
          iconActive={props.item.iconActive}
          filled={isActive()}
          class={cn('size-[18px]', isActive() && 'text-accent')}
        />
        <span class="min-w-0 flex-1 truncate text-left">
          <RowName item={props.item} />
        </span>
        <Show when={props.activeCall}>
          <span
            aria-hidden="true"
            class="pointer-events-none flex size-3.5 shrink-0 items-center justify-center text-accent"
          >
            <PhoneCallIcon class="size-full" />
          </span>
        </Show>
        <Show when={!isGoToLeaderActive() && props.badge}>
          {(badge) => (
            <NextMeetingBadgePill
              label={badge()}
              class="static translate-x-0 ring-0"
            />
          )}
        </Show>
        <Show when={!isGoToLeaderActive() && unreadLabel(props.unreadCount)}>
          {(count) => (
            <span
              aria-hidden="true"
              data-sidebar-unread-count=""
              class="pointer-events-none shrink-0 text-xs font-medium tabular-nums text-accent"
            >
              {count()}
            </span>
          )}
        </Show>
        <Show when={isGoToLeaderActive() && props.item.hotkeyToken}>
          {(token) => (
            <span
              aria-hidden="true"
              data-sidebar-goto-hint
              class="pointer-events-none flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-xs bg-page text-xs"
            >
              <span class="flex size-full items-center justify-center rounded-xs border border-accent/30 bg-accent/10 text-accent">
                <Hotkey token={token()} />
              </span>
            </span>
          )}
        </Show>
      </Button>
    </SidebarOpenInSplitMenu>
  );

  return (
    <Show when={props.tree} fallback={row()}>
      {(tree) => (
        <div
          class="relative min-w-0"
          onKeyDown={(event) => {
            const opens = event.key === 'ArrowRight';
            if (!opens && event.key !== 'ArrowLeft') return;
            // Alt or Cmd with an arrow is the browser's Back and Forward, and
            // the row's menu, drawn elsewhere, uses the arrows itself.
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (!event.currentTarget.contains(event.target as Node)) return;
            event.preventDefault();
            if (tree().open !== opens) tree().onToggle();
          }}
        >
          {row()}
          <span class="absolute right-(--sidebar-action-inset) top-1/2 flex -translate-y-1/2">
            <ViewSidebar.Control
              class="rounded-md after:absolute after:-inset-1"
              aria-label={t(
                tree().open ? 'drive.collapseFolder' : 'drive.expandFolder',
                {
                  name: props.item.label,
                }
              )}
              aria-expanded={tree().open}
              onClick={tree().onToggle}
            >
              <CaretDownIcon
                class={cn(
                  'size-3 transition-transform -rotate-90',
                  tree().open && 'rotate-0'
                )}
              />
            </ViewSidebar.Control>
          </span>
        </div>
      )}
    </Show>
  );
};
