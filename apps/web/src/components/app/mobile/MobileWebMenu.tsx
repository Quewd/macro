import {
  SIDEBAR_NEW_BUTTON_CLASS,
  SidebarNewIcon,
} from '@app/components/view-shell/ViewCreateButton';
import {
  openQThread,
  syncQThread,
} from '@app/features/q-assistant/primitives/q-thread';
import { useIqOpen } from '@app/features/q-assistant/primitives/use-iq-open';
import { useTeleprompterEntry } from '@app/features/teleprompter/primitives/use-teleprompter-entry';
import { t } from '@app/lib/i18n';
import { closeSheetsForNavigation } from '@app/lib/split-router/solid/use-history-sheet';
import { navigateToSidebarView } from '@components/app/app-sidebar/sidebar';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useEmail, useUserId } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import DotsThreeIcon from '@icon/system/regular/dots-three.svg';
import SearchIcon from '@icon/system/regular/magnifying-glass.svg';
import ProjectorScreenIcon from '@icon/system/regular/projector-screen.svg';
import SidebarIcon from '@icon/system/regular/sidebar-simple.svg';
import { isRealNamePart, useOwnUserName } from '@queries/auth/user-name-self';
import { Button, cn } from '@ui';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  Show,
} from 'solid-js';
import { Dynamic } from 'solid-js/web';
import {
  isNavItemAvailable,
  moreMenuItems,
  SIDEBAR_NEXT_NAV_ITEMS,
  type SidebarNextMenuItem,
  visibleNavItems,
} from '../sidebar-next/nav-items';
import { navSectionForRailId, navSectionOf } from '../sidebar-next/nav-map';
import { ProfileSheet } from '../sidebar-next/profile-menu';
import { IQOutlineIcon } from '../sidebar-next/quewd-icons';
import { useNavItemGates } from '../sidebar-next/use-nav-item-gates';
import { useNavigationUnread } from '../use-navigation-unread';
import { MobileDrawer } from './MobileDrawer';
import { MobileWebRecents } from './MobileWebRecents';
import { MenuAccountRow } from './mobile-web-menu-account';
import { foregroundPageId } from './mobile-web-menu-parts';
import { MobileWebMenuState } from './mobile-web-menu-state';

/**
 * One of the menu's rows, sized like ChatGPT's and Claude's phone sidebars:
 * 40px tall on a 44px pitch, a 22px icon, 17px text. Pixel sizes, so a large
 * iOS text size does not blow the menu up.
 */
function MenuRow(props: {
  icon?: (props: { class?: string }) => JSX.Element;
  label: string;
  /** Drawn in place of the label text, which then names the row for screen readers. */
  mark?: JSX.Element;
  current?: boolean;
  /** Claude's New row: a filled surface even when not current. */
  filled?: boolean;
  unread?: boolean;
  trailing?: JSX.Element;
  onClick: () => void;
  attributes?: Record<string, string>;
}) {
  return (
    <button
      type="button"
      data-press-surface=""
      aria-current={props.current ? 'page' : undefined}
      class={cn(
        // Light grey rows; the current one sits on the raised plate in white,
        // as the desktop sidebar's selected row.
        'relative flex h-10 w-full shrink-0 items-center gap-3 rounded-[var(--radius-control,10px)] px-3 text-left text-[17px] text-ink-muted outline-none focus-visible:ring-2 focus-visible:ring-ink/50 aria-[current=page]:row-plate aria-[current=page]:font-medium aria-[current=page]:text-ink',
        props.filled && 'bg-ink/8'
      )}
      onClick={() => props.onClick()}
      {...props.attributes}
    >
      <Show when={props.icon}>
        {(icon) => (
          <Dynamic
            component={icon()}
            class={cn('size-[22px] shrink-0', props.current && 'text-accent')}
          />
        )}
      </Show>
      <Show
        when={props.mark}
        fallback={<span class="min-w-0 flex-1 truncate">{props.label}</span>}
      >
        <span class="flex min-w-0 flex-1">{props.mark}</span>
      </Show>
      <Show when={props.unread}>
        <span
          aria-label={t('nav.unreadItems')}
          class="size-2 shrink-0 rounded-full bg-accent"
        />
      </Show>
      {props.trailing}
    </button>
  );
}

/** The signed-in person's row, from what the account sheet shows. */
function MenuAccount(props: { onClick: () => void }) {
  const userId = useUserId();
  const email = useEmail();
  const userName = useOwnUserName();
  const name = createMemo(() => {
    const own = userName();
    const parts = [own?.first_name, own?.last_name]
      .map((part) => part?.trim())
      .filter((part): part is string => isRealNamePart(part));
    return parts.length > 0 ? parts.join(' ') : undefined;
  });
  return (
    <MenuAccountRow
      userId={userId()}
      name={name()}
      email={email()}
      onClick={props.onClick}
    />
  );
}

/**
 * The phone website's menu (ChatGPT's and Claude's phone sites; quewd.com's
 * sidebar: min(384px, 100vw - 48px) wide from the left, a 56px brand row, 44px
 * rows). Every destination is here: the rail's sections and More's pages on
 * top, then the page's own list. Picking anything closes it.
 */
export function MobileWebMenu() {
  const layout = useSplitLayout();
  const userId = useUserId();
  const iqOpen = useIqOpen();
  const gates = useNavItemGates();
  const unread = useNavigationUnread();
  const teleprompter = useTeleprompterEntry();
  const [moreOpen, setMoreOpen] = createSignal(false);
  const [profileOpen, setProfileOpen] = createSignal(false);
  const close = () => MobileWebMenuState.setOpen(false);
  // A row that goes somewhere: routes can push after the menu's Back entry is
  // released (a new Q thread, a lazy page), so keep that entry for the push
  // to land over rather than going Back over the new page.
  const closeForNavigation = () => {
    closeSheetsForNavigation();
    close();
  };

  // The rail's buttons in its order, each followed by its section's bell.
  const sections = createMemo(() => {
    const visible = visibleNavItems(gates());
    const items: SidebarNextMenuItem[] = [];
    for (const item of visible) {
      items.push(item);
      const bellId = navSectionForRailId(item.id)?.bell;
      const bell = SIDEBAR_NEXT_NAV_ITEMS.find((entry) => entry.id === bellId);
      if (
        bell &&
        isNavItemAvailable(bell, gates()) &&
        !visible.some((entry) => entry.id === bell.id)
      )
        items.push(bell);
    }
    return items;
  });
  const more = createMemo(() =>
    moreMenuItems(gates()).filter(
      (item) => !sections().some((entry) => entry.id === item.id)
    )
  );

  const currentSection = () => {
    const page = foregroundPageId();
    return page ? navSectionOf(page) : undefined;
  };
  const isCurrent = (item: SidebarNextMenuItem) => {
    const page = foregroundPageId();
    if (!page) return false;
    // iQ's thread opens inside Home; iQ's row is the lit one then.
    if (item.id === 'home' && iqOpen()) return false;
    if (page === item.id) return true;
    // A section's button stays lit on its other pages, as on the rail.
    const section = navSectionForRailId(item.id);
    return (
      section !== undefined &&
      section.id === currentSection() &&
      !SIDEBAR_NEXT_NAV_ITEMS.some(
        (entry) => entry.id === page && entry.id !== item.id
      )
    );
  };

  const open = (item: SidebarNextMenuItem) => {
    closeForNavigation();
    navigateToSidebarView({
      viewId: item.id,
      params: item.params,
      shiftKey: false,
      openWithSplit: layout.openWithSplit,
      referredFrom: 'sidebar',
    });
  };
  // The same centred New menu as the desktop's New button (chat, task, doc...).
  const openNew = async () => {
    close();
    const { setCreateMenuOpen } = await import(
      '@app/features/command/Launcher'
    );
    setCreateMenuOpen(true);
  };
  // Learn the thread another device started, so Recents hides it here too.
  createEffect(() => {
    const id = userId();
    if (id) void syncQThread(id);
  });
  const openQ = async () => {
    const id = userId();
    if (!id) return;
    closeForNavigation();
    layout.openWithSplit(
      { type: 'agent', id: await openQThread(id) },
      { referredFrom: 'sidebar' }
    );
  };
  const search = () => {
    closeForNavigation();
    navigateToSidebarView({
      viewId: 'search',
      shiftKey: false,
      openWithSplit: layout.openWithSplit,
      referredFrom: 'sidebar',
    });
  };

  return (
    <>
      <MobileDrawer
        side="left"
        open={MobileWebMenuState.open()}
        onOpenChange={MobileWebMenuState.setOpen}
      >
        <MobileDrawer.Portal mount={document.body}>
          <MobileDrawer.Overlay />
          <MobileDrawer.Content
            aria-label={t('nav.sidebar')}
            opaque
            data-mobile-web-menu=""
            class="w-[min(320px,calc(100vw-84px))] border-r-0 bg-panel pt-(--safe-top) shadow-none [--color-dialog:var(--color-panel)]"
          >
            <div class="flex h-14 shrink-0 items-center justify-between pr-2 pl-4.5">
              <span class="sidebar-title font-semibold text-ink">Quewd</span>
              <div class="flex items-center">
                <button
                  type="button"
                  aria-label={t('nav.search')}
                  class="flex size-10 items-center justify-center rounded-[10px] text-ink-muted"
                  onClick={search}
                >
                  <SearchIcon class="size-5" />
                </button>
                <button
                  type="button"
                  aria-label={t('nav.closeMenu')}
                  class="flex size-10 items-center justify-center rounded-[10px] text-ink-muted"
                  onClick={close}
                >
                  <SidebarIcon class="size-5" />
                </button>
              </div>
            </div>
            <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
              <nav
                aria-label={t('nav.sidebar')}
                class="flex shrink-0 flex-col gap-1 px-3 pt-1.5"
              >
                {/* The same matte black New with a fat + as the desktop sidebar. */}
                <Button
                  variant="secondary"
                  class={SIDEBAR_NEW_BUTTON_CLASS}
                  data-mobile-web-menu-new=""
                  onClick={() =>
                    fireAndForget(openNew(), 'mobile-web-menu-new')
                  }
                >
                  <SidebarNewIcon />
                  <span class="truncate">{t('nav.newItem')}</span>
                </Button>
                {/* Home, then iQ, then the rest. iQ and quewd read as plain
                    rows like the others (no special wordmark), and iQ sits
                    right after Home. */}
                <For each={sections()}>
                  {(item) => (
                    <>
                      <MenuRow
                        icon={item.icon}
                        label={item.label}
                        current={isCurrent(item)}
                        unread={unread.has(item.id)}
                        onClick={() => open(item)}
                        attributes={{ 'data-mobile-web-menu-item': item.id }}
                      />
                      <Show when={item.id === 'home'}>
                        <MenuRow
                          icon={IQOutlineIcon}
                          label={t('nav.quewAgent')}
                          current={iqOpen()}
                          onClick={openQ}
                          attributes={{ 'data-mobile-web-menu-q': '' }}
                        />
                      </Show>
                    </>
                  )}
                </For>
                <Show when={more().length > 0}>
                  <MenuRow
                    icon={DotsThreeIcon}
                    label={t('nav.more')}
                    onClick={() => setMoreOpen((value) => !value)}
                    attributes={{
                      'data-mobile-web-menu-more': '',
                      'aria-expanded': String(moreOpen()),
                    }}
                    trailing={
                      <CaretDownIcon
                        class={cn(
                          'size-4 shrink-0 text-ink-muted transition-transform',
                          moreOpen() && 'rotate-180'
                        )}
                      />
                    }
                  />
                  <Show when={moreOpen()}>
                    <For each={more()}>
                      {(item) => (
                        <MenuRow
                          icon={item.icon}
                          label={item.label}
                          current={foregroundPageId() === item.id}
                          unread={unread.has(item.id)}
                          onClick={() => open(item)}
                          attributes={{ 'data-mobile-web-menu-item': item.id }}
                        />
                      )}
                    </For>
                  </Show>
                </Show>
                {/* For its owner only, as on the desktop sidebar's last line. */}
                <Show when={teleprompter.available()}>
                  <MenuRow
                    icon={ProjectorScreenIcon}
                    label={t('teleprompter.title')}
                    current={foregroundPageId() === 'teleprompter'}
                    onClick={() => {
                      closeForNavigation();
                      teleprompter.open();
                    }}
                    attributes={{ 'data-mobile-web-menu-item': 'teleprompter' }}
                  />
                </Show>
              </nav>
              {/* The page's own list: Home's feed, or a view's navigation. */}
              <div
                ref={MobileWebMenuState.setSlot}
                data-mobile-web-menu-section=""
                // Picking a row of the page's list closes the menu, as a destination
                // does. A control inside a row (its menu, a checkbox) and the
                // list's tabs, filters and their popovers leave it open.
                onClick={(event) => {
                  const target = event.target;
                  if (!(target instanceof Element)) return;
                  // Popovers portal out of the menu but bubble here through Solid.
                  if (!event.currentTarget.contains(target)) return;
                  const row = target.closest('a[href], [data-press-surface]');
                  if (!row) return;
                  const control = target.closest(
                    'button, input, [role="checkbox"], [aria-haspopup]'
                  );
                  if (control && control !== row && row.contains(control))
                    return;
                  closeForNavigation();
                }}
                class="relative flex shrink-0 flex-col empty:hidden [--mobile-content-inset-top:0px] [--safe-top:0px] not-empty:mt-4"
              />
              <MobileWebRecents onPick={closeForNavigation} />
            </div>
            <div class="shrink-0 px-3 pt-2 pb-[max(12px,var(--safe-bottom,0px))]">
              <MenuAccount onClick={() => setProfileOpen(true)} />
            </div>
          </MobileDrawer.Content>
        </MobileDrawer.Portal>
      </MobileDrawer>
      <ProfileSheet open={profileOpen()} onOpenChange={setProfileOpen} />
    </>
  );
}
