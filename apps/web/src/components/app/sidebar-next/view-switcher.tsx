import { navigationPanel } from '@app/components/view-shell/navigation-panel';
import { openQThread } from '@app/features/q-assistant/primitives/q-thread';
import { useIqOpen } from '@app/features/q-assistant/primitives/use-iq-open';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { navigateToSidebarView } from '@components/app/app-sidebar/sidebar';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useUserId } from '@core/context/user';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { cn, Dropdown } from '@ui';
import { CheckIcon } from '@ui/icons';
import { For, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { SIDEBAR_NEXT_NAV_ITEMS, type SidebarNextNavItem } from './nav-items';
import { lightsSidebarRow } from './nav-map';
import { createPanelItems } from './panel-items';
import { IQOutlineIcon } from './quewd-icons';
import { useNavItemGates } from './use-nav-item-gates';

/** The open page's id, or an opened item's type. */
function currentPage(): string | undefined {
  const content = globalSplitManager()?.activeSplit()?.content();
  return content?.type === 'component' ? content.id : content?.type;
}

/**
 * The panel's title: the destination in use, opening a menu of all of them
 * with a check on that one.
 */
export function ViewSwitcher(props: {
  items: readonly SidebarNextNavItem[];
  /** Places the trigger, e.g. centred in the phone's top bar. */
  class?: string;
}) {
  const analytics = useAnalytics();
  const layout = useSplitLayout();
  const iqOpen = useIqOpen();
  const userId = useUserId();
  // The same row the side panel lights: the page's own, or none.
  const current = () => {
    if (iqOpen()) return undefined;
    const page = currentPage();
    if (!page) return undefined;
    const own = props.items.find((item) => item.id === page);
    if (own) return own;
    return props.items.find((item) => lightsSidebarRow(item.id, page));
  };
  // The menu lists what the side panel lists: iQ, its own row, follows Home.
  const openIq = () => {
    const id = userId();
    if (!id) return;
    analytics.track('sidebar_click', { view: 'iq', source: 'view_switcher' });
    fireAndForget(
      (async () =>
        layout.openWithSplit(
          { type: 'agent', id: await openQThread(id) },
          { referredFrom: 'sidebar' }
        ))(),
      'view-switcher-iq'
    );
  };
  // A page outside the list (Settings, More's pages) shows its own name.
  const label = () => {
    const page = currentPage();
    if (page === 'settings') return t('nav.settings');
    // iQ opens inside Home's split; the title names what is open.
    if (iqOpen()) return t('nav.quewAgent');
    // Mail and Calls live under Chat but are their own places; the title
    // names them, not the section (audit #31).
    if (page === 'mail') return t('viewMenus.mail');
    if (page === 'calls') {
      const own = SIDEBAR_NEXT_NAV_ITEMS.find((item) => item.id === page);
      if (own) return own.label;
    }
    return (
      current()?.label ??
      SIDEBAR_NEXT_NAV_ITEMS.find((item) => item.id === page)?.label ??
      props.items[0]?.label
    );
  };
  const open = (item: SidebarNextNavItem) => {
    analytics.track('sidebar_click', {
      view: item.id,
      source: 'view_switcher',
    });
    navigationPanel.openRow(item.id, () =>
      navigateToSidebarView({
        viewId: item.id,
        params: item.params,
        shiftKey: false,
        openWithSplit: layout.openWithSplit,
        referredFrom: 'sidebar',
      })
    );
  };

  return (
    <Dropdown placement="bottom-start">
      <Dropdown.Trigger
        variant="ghost"
        size="sm"
        class={cn('w-max min-w-0 max-w-full', props.class)}
        data-view-switcher=""
      >
        <span class="truncate sidebar-title font-semibold text-ink">
          {label()}
        </span>
        <CaretDownIcon class="size-3 shrink-0 transition-transform in-data-expanded:rotate-180" />
      </Dropdown.Trigger>
      <Dropdown.Content class="min-w-[14rem]">
        <Dropdown.Group>
          <For each={props.items}>
            {(item) => (
              <>
                <Dropdown.Item
                  class="gap-2.5"
                  data-view-switcher-item={item.id}
                  onSelect={() => open(item)}
                >
                  <Dynamic
                    component={item.icon}
                    class="size-4 shrink-0 text-ink-muted"
                  />
                  <span class="flex-1 truncate text-ink">{item.label}</span>
                  <Show when={current()?.id === item.id}>
                    <CheckIcon class="size-4 shrink-0 text-accent" />
                  </Show>
                </Dropdown.Item>
                <Show when={item.id === 'home'}>
                  <Dropdown.Item
                    class="gap-2.5"
                    data-view-switcher-item="iq"
                    onSelect={openIq}
                  >
                    <IQOutlineIcon class="size-4 shrink-0 text-ink-muted" />
                    <span class="flex-1 truncate text-ink">
                      {t('nav.quewAgent')}
                    </span>
                    <Show when={iqOpen()}>
                      <CheckIcon class="size-4 shrink-0 text-accent" />
                    </Show>
                  </Dropdown.Item>
                </Show>
              </>
            )}
          </For>
        </Dropdown.Group>
      </Dropdown.Content>
    </Dropdown>
  );
}

/**
 * The side panel's title menu on its own, with the panel's destinations: the
 * phone's Home bar shows the same "Home ▾" menu as the desktop side panel.
 */
export function PanelViewSwitcher(props: { class?: string }) {
  const gates = useNavItemGates();
  const items = createPanelItems(gates);
  return <ViewSwitcher items={items()} class={props.class} />;
}
