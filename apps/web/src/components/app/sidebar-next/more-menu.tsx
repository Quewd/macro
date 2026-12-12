import { openQapture } from '@app/features/screen-recorder/qapture-open';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import {
  navigateToSidebarView,
  sidebarContent,
} from '@components/app/app-sidebar/sidebar';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSettingsState } from '@core/constant/SettingsState';
import { useSettingsTabAvailable } from '@core/constant/settingsTabsConfig';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { isDesktopPlatform } from '@core/util/platform';
import DotsThreeIcon from '@icon/system/regular/dots-three.svg';
import DownloadIcon from '@icon/system/regular/download-simple.svg';
import RecordIcon from '@icon/system/regular/record.svg';
import SlidersIcon from '@icon/system/regular/sliders-horizontal.svg';
import { Dropdown } from '@ui';
import { createSignal, For, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { CustomizeSidebarModal } from './customize-sidebar-modal';
import {
  moreMenuItems,
  type NavItemGates,
  type SidebarNextMenuItem,
} from './nav-items';
import { isNavBell } from './nav-map';

export type MoreMenuProps = {
  gates: NavItemGates;
};

function navigateToItem(
  item: SidebarNextMenuItem,
  openWithSplit: ReturnType<typeof useSplitLayout>['openWithSplit'],
  analytics: ReturnType<typeof useAnalytics>,
  shiftKey: boolean
) {
  analytics.track('sidebar_click', { view: item.id });
  navigateToSidebarView({
    viewId: item.id,
    params: item.params,
    search: item.search,
    shiftKey,
    openWithSplit,
    referredFrom: 'sidebar',
  });
  globalSplitManager()?.returnFocus();
}

/**
 * The side panel's More row, last of its destinations, with a menu beside it.
 * Lists the hidden destinations; Qonnect and Qapture sit at the bottom. The icon at the top right opens the Customize sidebar modal.
 */
export function MoreMenu(props: MoreMenuProps) {
  const [customizeSidebarOpen, setCustomizeSidebarOpen] = createSignal(false);
  const [menuOpen, setMenuOpen] = createSignal(false);
  const analytics = useAnalytics();
  const layout = useSplitLayout();
  const { openSettings } = useSettingsState();
  const isTabAvailable = useSettingsTabAvailable();
  const showDownloads = () =>
    !isDesktopPlatform() && isTabAvailable('Downloads');
  const preloadItem = (item: SidebarNextMenuItem) =>
    layout.preloadContent(sidebarContent(item.id, item.params));
  // The panel lists each section's bell under it, so More leaves it out.
  const allItems = () =>
    moreMenuItems(props.gates).filter((item) => !isNavBell(item.id));
  // Qonnect sits at the bottom beside Qapture; the rest list above.
  const menuItems = () => allItems().filter((item) => item.id !== 'calls');
  const bottomItems = () => allItems().filter((item) => item.id === 'calls');
  // The first row leaves room on its right for the customize icon above it.
  const firstRow = () =>
    menuItems()[0]?.id ??
    (showDownloads() ? 'downloads' : (bottomItems()[0]?.id ?? 'qapture'));
  const firstRowClass = (id: string) => (firstRow() === id ? 'pr-10' : '');

  // Capture shift key before onSelect fires (which omits the event)
  let shiftHeld = false;
  const captureSplitIntent = (event: PointerEvent | KeyboardEvent) => {
    shiftHeld = event.shiftKey;
  };

  const renderNavItem = (item: SidebarNextMenuItem) => (
    <Dropdown.Item
      class={`gap-2 ${firstRowClass(item.id)}`}
      onMouseEnter={() => preloadItem(item)}
      onFocus={() => preloadItem(item)}
      onPointerDown={captureSplitIntent}
      onKeyDown={captureSplitIntent}
      onSelect={() =>
        navigateToItem(item, layout.openWithSplit, analytics, shiftHeld)
      }
    >
      <Dynamic component={item.icon} class="size-4 shrink-0 text-ink-muted" />
      <span class="flex-1 truncate text-ink">{item.label}</span>
    </Dropdown.Item>
  );

  return (
    <>
      <Dropdown
        placement="right-start"
        gutter={6}
        open={menuOpen()}
        onOpenChange={setMenuOpen}
      >
        <Dropdown.Trigger
          aria-label={t('nav.more')}
          variant="ghost"
          size="md"
          class="h-(--sidebar-row-height) w-full cursor-default justify-start gap-(--sidebar-label-gap) rounded-[var(--radius-control,10px)] px-(--sidebar-item-inset) text-sm font-normal hover:row-plate!"
          draggable={false}
          data-sidebar-next-item="more"
        >
          <DotsThreeIcon class="size-[18px] shrink-0" />
          <span class="truncate">{t('nav.more')}</span>
        </Dropdown.Trigger>
        <Dropdown.Content class="relative min-w-[14rem]">
          <Dropdown.Item
            class="absolute top-2.5 right-2.5 z-10 size-7 justify-center rounded-md p-0 text-white data-highlighted:bg-ink/10 data-highlighted:ring-2 data-highlighted:ring-accent"
            aria-label={t('nav.customizeSidebar')}
            title={t('nav.customizeSidebar')}
            data-more-item="customize"
            onSelect={() => {
              setMenuOpen(false);
              setCustomizeSidebarOpen(true);
            }}
          >
            <SlidersIcon class="size-4" />
          </Dropdown.Item>
          <Show when={menuItems().length > 0}>
            <Dropdown.Group>
              <For each={menuItems()}>{renderNavItem}</For>
            </Dropdown.Group>
          </Show>

          <Dropdown.Group>
            <Show when={showDownloads()}>
              <Dropdown.Item
                class={`gap-2 ${firstRowClass('downloads')}`}
                data-more-item="downloads"
                onSelect={() => {
                  analytics.track('sidebar_click', { view: 'downloads' });
                  openSettings('Downloads');
                }}
              >
                <DownloadIcon class="size-4 shrink-0 text-ink-muted" />
                <span class="flex-1 truncate text-ink">
                  {t('nav.downloads')}
                </span>
              </Dropdown.Item>
            </Show>
          </Dropdown.Group>

          <Dropdown.Group>
            <For each={bottomItems()}>{renderNavItem}</For>
            <Show when={!isTouchDevice()}>
              <Dropdown.Item
                class={`gap-2 ${firstRowClass('qapture')}`}
                data-more-item="qapture"
                onSelect={() => {
                  analytics.track('sidebar_click', { view: 'qapture' });
                  openQapture();
                }}
              >
                <RecordIcon class="size-4 shrink-0 text-ink-muted" />
                <span class="flex-1 truncate text-ink">{t('nav.qapture')}</span>
              </Dropdown.Item>
            </Show>
          </Dropdown.Group>
        </Dropdown.Content>
      </Dropdown>

      <CustomizeSidebarModal
        gates={props.gates}
        open={customizeSidebarOpen()}
        onOpenChange={setCustomizeSidebarOpen}
      />
    </>
  );
}
