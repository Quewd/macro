import { DEFAULT_ASIDE_LAYOUT, ViewSidebar } from '@app/components/view-shell';
import { navigationPanel } from '@app/components/view-shell/navigation-panel';
import { useCalendarPreferences } from '@app/features/calendar/utils/preferences';
import { useHasActiveChannelsCall } from '@app/features/channels-view/use-has-active-call';
import { APP_TOUR } from '@app/features/command/sidebar/tour';
import { openQThread } from '@app/features/q-assistant/primitives/q-thread';
import { useIqOpen } from '@app/features/q-assistant/primitives/use-iq-open';
import {
  assetsFoldersOpen,
  assetsPanel,
  setAssetsFoldersOpen,
} from '@app/features/quewd-data/sounds-open';
import { QaptureRailButton } from '@app/features/screen-recorder/components/qapture-rail-button';
import { useFeatureFlag } from '@app/lib/analytics/posthog';
import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { navigateToSidebarView } from '@components/app/app-sidebar/sidebar';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { enableTimeTracking } from '@core/constant/featureFlags';
import { useUserId } from '@core/context/user';
import {
  appNavigationAttribute,
  hotkeyScopeNeutralAttribute,
} from '@core/dom-selectors';
import { TOKENS } from '@core/hotkey/tokens';
import { fireAndForget } from '@core/util/fireAndForget';
import { lazyNamed } from '@core/util/lazyNamed';
import { onElementConnect } from '@core/util/onElementConnect';
import { hasOverlayTitleBar } from '@core/util/platform';
import NotePencilIcon from '@icon/system/regular/note-pencil.svg';
import { Button, cn } from '@ui';
import { tourTarget } from '@ui/components/Tour';
import {
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Suspense,
  Switch,
} from 'solid-js';
import { match } from 'ts-pattern';
import { startNewChat } from '../start-new-chat';
import { setTitleBarControlsEnd } from '../title-bar-layout';
import { useNavigationUnread } from '../use-navigation-unread';
import { CreateRow } from './create-row';
import { FooterActions } from './footer-actions';
import { ListNav, type ListNavProps } from './list-nav';
import { NavGlyph } from './nav-glyph';
import {
  ASSETS_NAV_ID,
  isNavItemAvailable,
  SIDEBAR_NEXT_NAV_ITEMS,
  type SidebarNextNavItem,
  visibleNavItems,
} from './nav-items';
import { navSectionForRailId } from './nav-map';
import {
  createPanelHandover,
  hasPanelControls,
  hasPanelRows,
} from './panel-handover';
import { useNextMeetingBadge } from './queries/use-next-meeting-badge';
import {
  IQOutlineIcon,
  QuewdPanelIcon,
  QuewdSearchIcon,
  QuewdWordmark,
} from './quewd-icons';
import { ReturnToCallButton } from './return-to-call-button';
import { useNavItemGates } from './use-nav-item-gates';
import { ViewSwitcher } from './view-switcher';

const RunningTimerRail = lazyNamed(
  () => import('../../../features/time-tracking/running-timer-indicator'),
  'RunningTimerRail'
);

function ChannelsListNav(props: Omit<ListNavProps, 'activeCall'>) {
  const hasActiveCall = useHasActiveChannelsCall();
  return <ListNav {...props} activeCall={hasActiveCall()} />;
}

function CalendarListNav(props: Omit<ListNavProps, 'badge'>) {
  const badge = useNextMeetingBadge();
  return <ListNav {...props} badge={badge()?.label} />;
}

/** Assets, with its folders in a drop-down right under the row. */
function AssetsListNav(props: ListNavProps) {
  const layout = useSplitLayout();
  const open = () => Boolean(assetsPanel()) && assetsFoldersOpen();
  const toggle = () => {
    if (assetsPanel()) {
      setAssetsFoldersOpen(!assetsFoldersOpen());
      return;
    }
    // The folders belong to the Assets page: opening them goes there.
    setAssetsFoldersOpen(true);
    navigateToSidebarView({
      viewId: props.item.id,
      params: props.item.params,
      shiftKey: false,
      openWithSplit: layout.openWithSplit,
      referredFrom: 'sidebar',
    });
  };
  return (
    <ListNav
      {...props}
      tree={{ open: open(), onToggle: toggle }}
      // Pressing the row on its own page closes or opens the whole section and
      // shows the Assets root; the chevron leaves the page as it is.
      onReopen={() => {
        assetsPanel()?.openRoot();
        toggle();
      }}
    />
  );
}

/** Tasks wears the quewd wordmark; Messages' row is Chat. Home stays Home —
 * iQ is its own row (`IqRow`), added right after Home. */
function panelRow(item: SidebarNextNavItem): SidebarNextNavItem {
  return match(item.id)
    .with('tasks', () => ({ ...item, wordmark: 'quewd' as const }))
    .with('channels', () => ({ ...item, label: t('nav.chat') }))
    .otherwise(() => item);
}

/** The assistant row: opens the person's one ongoing Q thread in the split,
 * the way the phone menu's iQ row does. Home sits above it and opens the
 * home page; iQ jumps straight into the thread. */
function IqRow() {
  const layout = useSplitLayout();
  const userId = useUserId();
  const iqOpen = useIqOpen();
  const openIq = () => {
    const id = userId();
    if (!id) return;
    fireAndForget(
      (async () =>
        layout.openWithSplit(
          { type: 'agent', id: await openQThread(id) },
          { referredFrom: 'sidebar' }
        ))(),
      'sidebar-iq'
    );
  };
  return (
    <Button
      aria-label={t('nav.quewAgent')}
      variant="ghost"
      size="md"
      fullWidth
      class={cn(
        'h-(--sidebar-row-height) min-w-0 cursor-default justify-start gap-(--sidebar-label-gap) rounded-[var(--radius-control,10px)] px-(--sidebar-item-inset) text-sm font-normal',
        // As a ListNav row: the open page sits on the raised plate.
        iqOpen() ? 'row-plate! text-ink!' : 'hover:row-plate!'
      )}
      aria-current={iqOpen() ? 'page' : undefined}
      data-active={iqOpen() ? '' : undefined}
      draggable={false}
      data-sidebar-next-item="q-assistant"
      onClick={openIq}
    >
      <NavGlyph
        icon={IQOutlineIcon}
        iconActive={IQOutlineIcon}
        filled={false}
        class="size-[18px]"
      />
      <span class="min-w-0 flex-1 truncate text-left">
        <QuewdWordmark
          word="iQ"
          class="text-[15px] font-semibold tracking-[-0.007em] text-ink/85"
        />
      </span>
    </Button>
  );
}

/**
 * The panel's destinations in order: the person's rail order, with each
 * section's bell (Messages: Notifications) right under it.
 */
function createPanelItems(gates: ReturnType<typeof useNavItemGates>) {
  // Memoized so an unread change doesn't remount the rows.
  return createMemo(() =>
    visibleNavItems(gates()).flatMap((item): SidebarNextNavItem[] => {
      const bellId = navSectionForRailId(item.id)?.bell;
      const bell = SIDEBAR_NEXT_NAV_ITEMS.find((entry) => entry.id === bellId);
      const row = panelRow(item);
      return bell && isNavItemAvailable(bell, gates()) ? [row, bell] : [row];
    })
  );
}

/** The search palette, loaded on demand. */
async function openSearchPalette() {
  const { CommandState } = await import('@app/features/command');
  CommandState.open();
}

/**
 * The panel's search: the open page's own search, or the search palette on a
 * page with none.
 */
function SearchControl() {
  const search = () => navigationPanel.search();
  const label = () => search()?.label() ?? t('nav.search');
  const tooltip = () =>
    search()
      ? { content: label() }
      : { content: label(), hotkey: TOKENS.global.commandMenu };
  return (
    <Show when={!search()?.hidden}>
      <ViewSidebar.Control
        aria-label={label()}
        tooltip={tooltip()}
        data-view-sidebar-search=""
        onClick={() => {
          const own = search();
          if (own) own.open();
          else fireAndForget(openSearchPalette(), 'side-panel-search');
        }}
      >
        <QuewdSearchIcon class="size-4" />
      </ViewSidebar.Control>
    </Show>
  );
}

/** The open page's list controls; the last page's stay until they arrive. */
function PageActions() {
  let slot!: HTMLDivElement;
  let layer!: HTMLDivElement;
  onMount(() =>
    onCleanup(
      createPanelHandover({
        slot,
        layer,
        hasContent: hasPanelControls,
        settleFrames: 0,
        maxMs: 500,
        fadeMs: 0,
      })
    )
  );
  return (
    <>
      <div ref={layer} class="contents" />
      <div
        ref={(element) => {
          slot = element;
          navigationPanel.setActions(element);
        }}
        class="contents"
        data-side-panel-actions=""
      />
    </>
  );
}

/**
 * The open page's own navigation (ViewShell.Aside), or Pinned and Recents on
 * a page with none. What the last page listed stays until the new list is
 * ready, then fades out over it.
 */
function PageNavigation() {
  let slot!: HTMLDivElement;
  let layer!: HTMLDivElement;
  onMount(() =>
    onCleanup(
      createPanelHandover({
        slot,
        layer,
        hasContent: hasPanelRows,
        settleFrames: 2,
        maxMs: 900,
        fadeMs: 140,
      })
    )
  );
  return (
    <div class="relative min-h-0 flex-1">
      <div
        ref={(element) => {
          slot = element;
          navigationPanel.setSlot(element);
        }}
        class="absolute inset-0 isolate"
        data-side-panel-page=""
      />
      <div
        ref={layer}
        class="pointer-events-none absolute inset-0 bg-page empty:hidden data-holding:pointer-events-auto"
        data-side-panel-handover=""
      />
    </div>
  );
}

/** The line between the panel and the page, dragged to size the panel. */
function ResizeHandle(props: { onDrag: (dragging: boolean) => void }) {
  let pointer: number | undefined;
  return (
    <div
      aria-hidden="true"
      data-navigation-panel-resize=""
      class="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        pointer = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        props.onDrag(true);
      }}
      onPointerMove={(event) => {
        if (pointer !== event.pointerId) return;
        const left = navigationPanel.element()?.getBoundingClientRect().left;
        navigationPanel.resize(event.clientX - (left ?? 0));
      }}
      onLostPointerCapture={() => {
        pointer = undefined;
        props.onDrag(false);
      }}
      onDblClick={() => navigationPanel.resize(DEFAULT_ASIDE_LAYOUT.width)}
    />
  );
}

/**
 * The window's one side panel: which page is open, with search; New, the
 * destinations, and More; then what the open page lists; and the person with
 * their usage at the bottom. Only the middle part changes from page to page.
 *
 * It opens and closes only when asked (the title bar's panel button, or
 * Shift+Cmd+S). Closed, it takes no width but stays mounted, so the page's
 * list keeps its scroll.
 */
export function SidePanel() {
  const gates = useNavItemGates();
  const timeTrackingFlag = useFeatureFlag(enableTimeTracking);
  const unread = useNavigationUnread();
  const [calendarPreferences] = useCalendarPreferences();
  const items = createPanelItems(gates);
  const [dragging, setDragging] = createSignal(false);
  const closed = () => !navigationPanel.isOpen();

  onCleanup(() => {
    navigationPanel.setElement(undefined);
    navigationPanel.setSlot(undefined);
    navigationPanel.setActions(undefined);
    navigationPanel.setCreateSlot(undefined);
    navigationPanel.setSearchSlot(undefined);
  });

  return (
    <>
      <Show when={closed() && !hasOverlayTitleBar()}>
        <SidePanelOpener />
      </Show>
      <div
        ref={(element) => navigationPanel.setElement(element)}
        data-ui="side-panel"
        class={cn(
          'relative h-full shrink-0 overflow-hidden bg-page',
          !dragging() &&
            'transition-[width] duration-140 ease-out motion-reduce:transition-none'
        )}
        style={{ width: closed() ? '0px' : `${navigationPanel.width()}px` }}
        inert={closed()}
        aria-hidden={closed()}
      >
        {/* The content keeps its width while the panel opens or closes. */}
        <div
          class={cn(
            'flex h-full flex-col',
            // The window buttons float over the panel's top: it starts below.
            hasOverlayTitleBar() ? 'pt-[44px]' : 'pt-1'
          )}
          style={{ width: `${navigationPanel.width()}px` }}
        >
          <div
            {...hotkeyScopeNeutralAttribute}
            class="flex shrink-0 flex-col"
            data-side-panel-top=""
          >
            <div class="flex h-11 items-center gap-1 pr-(--sidebar-header-action-inset) pl-(--sidebar-gutter)">
              <div class="flex min-w-0 flex-1">
                <ViewSwitcher items={items()} />
              </div>
              <PageActions />
              <SearchControl />
            </div>
            <nav
              {...appNavigationAttribute}
              aria-label={t('nav.main')}
              class={cn(
                'px-(--sidebar-gutter) pt-1 pb-2',
                // Assets' own folders carry straight on from its row.
                assetsPanel() && assetsFoldersOpen() && 'pb-0'
              )}
            >
              <ul class="flex flex-col gap-(--sidebar-row-gap)">
                {/* The open page's own New takes this row's place. */}
                <li ref={tourTarget(APP_TOUR.createMenu)}>
                  <div
                    ref={(element) => navigationPanel.setCreateSlot(element)}
                    class="contents"
                  />
                  <Show when={!navigationPanel.hasCreate()}>
                    <CreateRow />
                  </Show>
                </li>
                <For each={items()}>
                  {(item) => (
                    <>
                      <li
                        data-sidebar-bell={
                          item.id === 'notifications' ? '' : undefined
                        }
                      >
                        <Switch
                          fallback={
                            <ListNav
                              item={item}
                              unread={unread.has(item.id)}
                              unreadCount={unread.count(item.id)}
                            />
                          }
                        >
                          <Match when={item.id === ASSETS_NAV_ID}>
                            <AssetsListNav item={item} />
                          </Match>
                          <Match when={item.id === 'channels'}>
                            <Suspense
                              fallback={
                                <ListNav
                                  item={item}
                                  unread={unread.has(item.id)}
                                  unreadCount={unread.count(item.id)}
                                />
                              }
                            >
                              <ChannelsListNav
                                item={item}
                                unread={unread.has(item.id)}
                                unreadCount={unread.count(item.id)}
                              />
                            </Suspense>
                          </Match>
                          <Match
                            when={
                              item.id === 'calendar' &&
                              calendarPreferences.showNextMeetingBadge
                            }
                          >
                            <Suspense fallback={<ListNav item={item} />}>
                              <CalendarListNav item={item} />
                            </Suspense>
                          </Match>
                        </Switch>
                      </li>
                      <Show when={item.id === 'home'}>
                        <li>
                          <IqRow />
                        </li>
                      </Show>
                    </>
                  )}
                </For>
              </ul>
            </nav>
          </div>

          <div
            ref={(element) => navigationPanel.setSearchSlot(element)}
            class="shrink-0 empty:hidden"
          />
          <PageNavigation />

          {/* Qapture's options dialog stays mounted; it opens from More and
            the create palette. */}
          <QaptureRailButton showButton={false} />
          <div {...hotkeyScopeNeutralAttribute} class="shrink-0">
            <div class="flex items-center gap-1 px-(--sidebar-gutter) empty:hidden">
              <ReturnToCallButton />
              <Show when={timeTrackingFlag().enabled}>
                <Suspense>
                  <RunningTimerRail />
                </Suspense>
              </Show>
            </div>
            <FooterActions />
          </div>
        </div>
        <ResizeHandle onDrag={setDragging} />
      </div>
    </>
  );
}

/**
 * The closed panel's button on the web, which has no title bar to hold it: it
 * sits at the window's top left, and the page's title starts after it.
 */
function SidePanelOpener() {
  onCleanup(() => setTitleBarControlsEnd(0));
  const publish = (element: HTMLDivElement) =>
    onElementConnect(element, () =>
      setTitleBarControlsEnd(element.getBoundingClientRect().right)
    );
  return (
    <div
      ref={publish}
      class="absolute top-0 left-2 z-window-controls flex h-11 items-center gap-px"
      data-side-panel-opener=""
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('nav.showNavigation')}
        tooltip={{
          content: t('nav.showNavigation'),
          hotkey: TOKENS.workspace.toggleNavigation,
        }}
        onClick={() => navigationPanel.setOpen(true)}
      >
        <QuewdPanelIcon class="size-[18px]" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t('nav.newChat')}
        tooltip={{ content: t('nav.newChat') }}
        onClick={() => {
          const manager = globalSplitManager();
          if (manager) startNewChat(manager);
        }}
      >
        <NotePencilIcon class="size-[18px]" />
      </Button>
    </div>
  );
}
