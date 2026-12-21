import { useViewControlHotkeys } from '@app/components/view-shell';
import {
  ListHeader,
  ListHeaderSearch,
} from '@app/components/view-shell/ListHeader';
import { ASK_IQ_INSTRUCTIONS } from '@app/components/view-shell/page-controls-ask-iq';
import { PageControlsMenu } from '@app/components/view-shell/page-controls-menu';
import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { Show, Suspense } from 'solid-js';
import { DriveBreadcrumbsOutlet } from '../components/DriveBreadcrumbs';
import { useDriveView } from '../context/drive-context';
import { DRIVE_SORT_OPTIONS } from '../core/types';
import { DriveCreateMenu } from '../drive-create-menu';
import { useDriveFilters } from '../filters/use-drive-filters';
import { DriveFilterMenu } from './drive-filter-menu';

export function DriveHeader() {
  const { state } = useDriveView();

  const isRecent = () => {
    const location = state.value().location;

    return location.kind === 'tab' && location.tab === 'recent';
  };

  const panel = useSplitPanelOrThrow();

  let focusSearch: (() => void) | undefined;
  const filters = useDriveFilters();

  useViewControlHotkeys({
    scopeId: panel.splitHotkeyScope,
    enabled: () => panel.isPanelActive() && !isTouchDevice(),
    search: {
      description: 'Search Assets',

      condition: () => !state.projectId(),

      run: () => {
        focusSearch?.();

        return true;
      },
    },
  });

  return (
    <Show when={!isTouchDevice()}>
      <ListHeader
        title={<DriveBreadcrumbsOutlet aria-label="Assets location" />}
        menu={
          <PageControlsMenu
            askIq={{
              instructions: ASK_IQ_INSTRUCTIONS.assets,
              query: () => state.value().search,
            }}
            filter={
              state.value().location.kind === 'tab'
                ? {
                    activeCount: filters.activeCount(),
                    control: (
                      <Suspense>
                        <DriveFilterMenu />
                      </Suspense>
                    ),
                  }
                : undefined
            }
            choices={
              isRecent()
                ? []
                : [
                    {
                      key: 'sort',
                      label: t('viewMenus.sort'),
                      value: state.value().sort,
                      options: DRIVE_SORT_OPTIONS,
                      onChange: (sort) =>
                        state.setSort(
                          sort as Parameters<typeof state.setSort>[0]
                        ),
                    },
                  ]
            }
          />
        }
      >
        <DriveCreateMenu presentation="toolbar" />
        <Show when={!state.projectId()}>
          <ListHeaderSearch
            label="Search Assets"
            placeholder={t('drive.searchDrivePlaceholder')}
            value={state.value().search}
            focusResults={() => panel.panelRef()?.focus()}
            onValueChange={state.setSearch}
            registerFocus={(focus) => {
              focusSearch = focus;
            }}
          />
        </Show>
      </ListHeader>
    </Show>
  );
}
