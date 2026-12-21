import { useViewControlHotkeys, ViewSidebar } from '@app/components/view-shell';
import {
  ListHeader,
  ListHeaderSearch,
} from '@app/components/view-shell/ListHeader';
import { ASK_IQ_INSTRUCTIONS } from '@app/components/view-shell/page-controls-ask-iq';
import {
  type PageControlsApi,
  PageControlsMenu,
} from '@app/components/view-shell/page-controls-menu';
import { SoupActiveFiltersBar } from '@app/features/next-soup/soup-view/filters-bar/soup-active-filters-bar';
import { UnifiedFilterDropdown } from '@app/features/next-soup/soup-view/filters-bar/unified-filter-dropdown';
import { useFilterRefinements } from '@app/features/next-soup/soup-view/filters-bar/use-filter-refinements';
import { NewCallButton } from '@app/features/next-soup/soup-view/NewCallButton';
import { DEFAULT_SORT_OPTIONS } from '@app/features/next-soup/soup-view/sort-options';
import { useSoupView } from '@app/features/next-soup/soup-view/soup-view-context';
import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { match } from 'ts-pattern';

/** Title, list controls, and active filter chips above the Calls list. */
export function CallsHeader() {
  const view = useSoupView();
  const panel = useSplitPanelOrThrow();
  let focusSearch: (() => void) | undefined;
  let controls: PageControlsApi | undefined;
  useViewControlHotkeys({
    scopeId: panel.splitHotkeyScope,
    enabled: panel.isPanelActive,
    search: {
      description: t('calls.searchPlaceholder'),
      run: () => {
        focusSearch?.();
        return true;
      },
    },
    sort: {
      description: 'Sort Qonnect',
      run: () => {
        if (!controls) return false;
        controls.openChoice('sort');
        return true;
      },
    },
  });
  const { consolidatedFiltersList, resetToTabDefaults } =
    useFilterRefinements();
  const title = () =>
    match(view.activeTab())
      .with('missed', () => t('viewMenus.missedCalls'))
      .with('unattended', () => t('viewMenus.unattendedCalls'))
      .otherwise(() => t('viewMenus.calls'));

  return (
    <>
      <ListHeader
        title={<ViewSidebar.Title caret={false}>{title()}</ViewSidebar.Title>}
        menu={
          <PageControlsMenu
            api={(api) => {
              controls = api;
            }}
            askIq={{
              instructions: ASK_IQ_INSTRUCTIONS.calls,
              query: view.searchText,
            }}
            filter={{
              activeCount: consolidatedFiltersList().length,
              control: <UnifiedFilterDropdown hideLabel variant="ghost" />,
            }}
            choices={[
              {
                key: 'sort',
                label: t('viewMenus.sort'),
                value:
                  DEFAULT_SORT_OPTIONS.find(
                    (option) => option.value === view.soup.sort.active()[0]?.id
                  )?.value ?? 'updated_at',
                options: DEFAULT_SORT_OPTIONS.map((option) => ({
                  id: option.value,
                  label: option.label,
                  icon: option.icon,
                })),
                onChange: (id) =>
                  view.soup.sort.setAll([
                    id as (typeof DEFAULT_SORT_OPTIONS)[number]['value'],
                  ]),
              },
            ]}
          />
        }
      >
        <NewCallButton />
        <ListHeaderSearch
          label={t('calls.searchPlaceholder')}
          value={view.searchText()}
          onValueChange={view.setSearchText}
          focusResults={() => panel.panelRef()?.focus()}
          registerFocus={(focus) => (focusSearch = focus)}
        />
      </ListHeader>
      <SoupActiveFiltersBar
        filters={consolidatedFiltersList()}
        onClearAll={resetToTabDefaults}
      />
    </>
  );
}
