import { ListFilterDropdown } from '@app/components/view-shell';
import {
  registerMenuFilter,
  registerViewFilter,
} from '@app/components/view-shell/view-filter-opener';
import {
  type ConsolidatedFilter,
  ConsolidatedFilterChip,
  type FilterValue,
} from '@app/features/next-soup/soup-view/filters-bar/consolidated-filter-chip';
import { t } from '@app/lib/i18n';
import { EntityIcon } from '@core/component/EntityIcon';
import { TOKENS } from '@core/hotkey/tokens';
import CaretRightIcon from '@icon/system/regular/caret-right.svg';
import ListIcon from '@icon/system/regular/list.svg';
import SlidersIcon from '@icon/system/regular/sliders-horizontal.svg';
import SquaresFourIcon from '@icon/system/regular/squares-four.svg';
import { Button, Dropdown, Hotkey } from '@ui';
import {
  CheckIcon,
  FilterIcon,
  ShareIcon,
  SortIcon as SortAscIcon,
  SortDescendingIcon as SortDescIcon,
  AgentIcon as SparkleIcon,
  TrashIcon,
} from '@ui/icons';
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { match } from 'ts-pattern';
import { useDriveView } from '../../context/drive-context';
import { useDriveRedesign } from '../../context/drive-redesign-context';
import type { DriveShareScope } from '../../core/drive-share-provenance';
import { DRIVE_SORT_OPTIONS, type DriveSort } from '../../core/types';
import {
  type DriveFilterGroupId,
  driveModifiedFilterOptions,
  driveTypeFilterOptions,
  useDriveFilters,
} from '../../filters/use-drive-filters';
import { createDriveAskAi } from '../../primitives/drive-ask-ai';
import { folderToProjectEntity } from '../shared/use-drive-display-items';

type DriveFilters = ReturnType<typeof useDriveFilters>;

/**
 * The Soup filter bar's chip for one active Drive filter group. Each chip is
 * built once per group, with every field read through accessors or getters,
 * so a selection or a language change updates it in place and never closes
 * its open menu. Call it under an owner: its option lists are memos.
 */
function driveFilterChip(
  filters: DriveFilters,
  group: DriveFilterGroupId
): ConsolidatedFilter {
  const toggle = (id: string) =>
    filters.setSelected(group, id, !filters.isSelected(group, id));
  const base = {
    key: `drive-${group}`,
    onRemoveAll: () => filters.clearGroup(group),
    isValueActive: (id: string) => filters.isSelected(group, id),
  };

  return match(group)
    .with('tags', () => {
      const options = () => filters.tagGroup().options;
      return {
        ...base,
        get categoryLabel() {
          return t('drive.filterTagsLabel');
        },
        values: (): FilterValue[] =>
          filters.selectedIds('tags').map((id) => {
            const option = options().find((tag) => tag.id === id);
            return { id, label: option?.label ?? id, icon: option?.icon };
          }),
        searchableOptions: options,
        activeSearchableIds: () => [...filters.selectedIds('tags')],
        onSearchableChange: (ids: string[]) =>
          filters.setGroupSelection('tags', ids),
        get searchPlaceholder() {
          return t('drive.filterTagsSearchPlaceholder');
        },
      };
    })
    .with('type', () => {
      const options = createMemo(() =>
        driveTypeFilterOptions().map((option) => ({
          id: option.id,
          label: option.label,
          icon: () => <EntityIcon targetType={option.type} size="xs" />,
        }))
      );
      return {
        ...base,
        get categoryLabel() {
          return t('drive.filterTypeLabel');
        },
        multiple: true,
        get availableOptions() {
          return options();
        },
        onToggleValue: toggle,
        values: (): FilterValue[] =>
          options().filter((option) => filters.isSelected('type', option.id)),
      };
    })
    .with('created-by', () => ({
      ...base,
      get categoryLabel() {
        return t('drive.filterCreatorLabel');
      },
      values: (): FilterValue[] =>
        filters.selectedIds('created-by').map((id) => ({
          id,
          label: filters.creatorLabel(id),
          icon: filters.creatorPresets().find((preset) => preset.id === id)
            ?.icon,
        })),
      createSource: filters.creatorSource,
      activeSearchableIds: () => [...filters.selectedIds('created-by')],
      onSearchableChange: (ids: string[]) =>
        filters.setGroupSelection('created-by', ids),
      get searchPlaceholder() {
        return t('drive.filterPeopleSearchPlaceholder');
      },
      preserveOptionOrder: true,
    }))
    .with('modified', () => {
      const options = createMemo(() =>
        driveModifiedFilterOptions().map((option) => ({
          id: option.id,
          label: option.label,
        }))
      );
      return {
        ...base,
        get categoryLabel() {
          return t('drive.filterModifiedLabel');
        },
        get availableOptions() {
          return options();
        },
        onToggleValue: toggle,
        values: (): FilterValue[] =>
          options().filter((option) =>
            filters.isSelected('modified', option.id)
          ),
      };
    })
    .with('scope', () => {
      const options = createMemo(() => [
        { id: 'default', label: t('drive.filterSourceDefault') },
        { id: 'all', label: t('drive.filterScopeAll') },
        { id: 'attachments', label: t('drive.filterScopeAttachments') },
      ]);
      return {
        ...base,
        get categoryLabel() {
          return t('drive.filterSourceLabel');
        },
        get availableOptions() {
          return options();
        },
        // Picking the source already shown changes nothing; a new source
        // starts with no other filters.
        onToggleValue: (id: string) => {
          if (!filters.isSelected('scope', id))
            filters.setSelected('scope', id, true);
        },
        values: (): FilterValue[] =>
          options().filter((option) => filters.isSelected('scope', option.id)),
      };
    })
    .exhaustive();
}

/**
 * The title row's controls as one dropdown menu, opened by the sliders
 * button, as Claude's menus: a row per action (icon, label, then a shortcut
 * or a chevron), groups split by lines. It floats over the page, so opening
 * it moves nothing; a click outside or on the button again closes it. Filter
 * opens the app's shared filter menu (`ListFilterDropdown`) in the same spot.
 * There is no New here: New lives in the sidebar.
 */
export function DriveControlsMenu(props: {
  filterOpen: boolean;
  onFilterOpenChange: (open: boolean) => void;
  showFilters: boolean;
  showViewMode: boolean;
  showSort: boolean;
}) {
  const { state, sidebar } = useDriveView();
  const { host, selectedEntities, preferences, trashMenu } = useDriveRedesign();
  const filters = useDriveFilters();
  const askAi = createDriveAskAi(host.askAi, 'drive-ask-ai');
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  // Filter was picked: the filter menu opens once this one has handed focus
  // back, so the two never fight over it.
  let filterNext = false;

  const activeFolder = createMemo(() => {
    const id = state.projectId();
    if (!id) return undefined;
    const found = sidebar.folders().find((folder) => folder.id === id);
    return found ? folderToProjectEntity(found) : undefined;
  });

  const handleAskAi = () =>
    askAi.ask({
      selected: selectedEntities(),
      folder: activeFolder(),
      location: state.value().location,
      shareScope: filters.shareScope(),
      searchQuery: state.value().search,
    });

  const sortIcon = () =>
    preferences.sortDirection() === 'asc' ? (
      <SortAscIcon class="size-4 shrink-0" aria-hidden="true" />
    ) : (
      <SortDescIcon class="size-4 shrink-0" aria-hidden="true" />
    );

  return (
    <>
      <Dropdown open={open()} onOpenChange={setOpen} placement="bottom-end">
        <Dropdown.Trigger
          as={Button}
          variant="ghost"
          size="icon-sm"
          ref={trigger}
          class="ml-auto rounded-full"
          aria-label={t('nav.pageControls')}
          tooltip={t('nav.pageControls')}
          data-drive-controls-menu=""
        >
          <SlidersIcon class="size-[18px]" aria-hidden="true" />
        </Dropdown.Trigger>
        <Dropdown.Content
          class="min-w-60 max-w-80"
          data-drive-controls-menu-content=""
          onCloseAutoFocus={(event: Event) => {
            if (!filterNext) return;
            filterNext = false;
            event.preventDefault();
            props.onFilterOpenChange(true);
          }}
        >
          <Show when={trashMenu()}>
            {(action) => (
              <Dropdown.Group>
                <Dropdown.Item
                  data-testid="drive-empty-trash-menu"
                  disabled={!action().enabled()}
                  onSelect={action().run}
                >
                  <TrashIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="flex-1">{action().label()}</span>
                </Dropdown.Item>
              </Dropdown.Group>
            )}
          </Show>

          <Show when={props.showFilters}>
            <Dropdown.Group>
              <Dropdown.Item
                data-testid="drive-ask-ai"
                disabled={askAi.pending()}
                onSelect={handleAskAi}
              >
                <SparkleIcon class="size-4 shrink-0" aria-hidden="true" />
                <span class="flex-1">{t('entityActions.askQuewd')}</span>
              </Dropdown.Item>
              <Dropdown.Item
                data-testid="drive-filter-menu"
                onSelect={() => {
                  filterNext = true;
                }}
              >
                <FilterIcon class="size-4 shrink-0" aria-hidden="true" />
                <span class="flex-1">{t('drive.filterFiles')}</span>
                <Show when={filters.activeCount() > 0}>
                  <span class="rounded-full bg-accent/15 px-1.5 text-xs tabular-nums text-ink">
                    {filters.activeCount()}
                  </span>
                </Show>
                <Hotkey token={TOKENS.soup.filter} theme="subtle" />
              </Dropdown.Item>
            </Dropdown.Group>
          </Show>

          <Show when={props.showFilters && filters.isShared()}>
            <Dropdown.Group>
              <Dropdown.Sub overlap overflowPadding={8}>
                <Dropdown.SubTrigger data-testid="drive-share-scope-tabs">
                  <ShareIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="flex-1">{t('drive.sharedScopeLabel')}</span>
                  <CaretRightIcon
                    class="size-3.5 shrink-0 text-ink-muted"
                    aria-hidden="true"
                  />
                </Dropdown.SubTrigger>
                <Dropdown.SubContent class="min-w-48">
                  <Dropdown.RadioGroup
                    value={filters.shareScope()}
                    onChange={(value) =>
                      filters.setShareScope(value as DriveShareScope)
                    }
                  >
                    <For each={SHARE_SCOPES}>
                      {(scope) => (
                        <Dropdown.RadioItem value={scope.value} closeOnSelect>
                          <span class="flex-1">{t(scope.label)}</span>
                          <Dropdown.ItemIndicator>
                            <CheckIcon class="size-3.5 text-accent" />
                          </Dropdown.ItemIndicator>
                        </Dropdown.RadioItem>
                      )}
                    </For>
                  </Dropdown.RadioGroup>
                </Dropdown.SubContent>
              </Dropdown.Sub>
            </Dropdown.Group>
          </Show>

          <Show when={props.showViewMode}>
            <Dropdown.Group>
              <Dropdown.RadioGroup
                value={preferences.viewMode()}
                onChange={(value) =>
                  preferences.setViewMode(value === 'grid' ? 'grid' : 'list')
                }
              >
                <Dropdown.RadioItem
                  value="list"
                  closeOnSelect
                  data-drive-view-mode="list"
                >
                  <ListIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="flex-1">{t('drive.viewListMenu')}</span>
                  <Dropdown.ItemIndicator>
                    <CheckIcon class="size-3.5 text-accent" />
                  </Dropdown.ItemIndicator>
                </Dropdown.RadioItem>
                <Dropdown.RadioItem
                  value="grid"
                  closeOnSelect
                  data-drive-view-mode="grid"
                >
                  <SquaresFourIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="flex-1">{t('drive.viewGridMenu')}</span>
                  <Dropdown.ItemIndicator>
                    <CheckIcon class="size-3.5 text-accent" />
                  </Dropdown.ItemIndicator>
                </Dropdown.RadioItem>
              </Dropdown.RadioGroup>
              <Show when={props.showSort}>
                <Dropdown.Sub overlap overflowPadding={8}>
                  <Dropdown.SubTrigger data-drive-sort-menu="">
                    {sortIcon()}
                    <span class="flex-1">{t('drive.sortBy')}</span>
                    <CaretRightIcon
                      class="size-3.5 shrink-0 text-ink-muted"
                      aria-hidden="true"
                    />
                  </Dropdown.SubTrigger>
                  <Dropdown.SubContent class="min-w-48">
                    <Dropdown.Group>
                      <Dropdown.RadioGroup
                        value={state.value().sort}
                        onChange={(value) => state.setSort(value as DriveSort)}
                      >
                        <For each={DRIVE_SORT_OPTIONS}>
                          {(option) => (
                            <Dropdown.RadioItem value={option.id}>
                              <span class="flex-1">{option.label}</span>
                              <Dropdown.ItemIndicator>
                                <CheckIcon class="size-3.5 text-accent" />
                              </Dropdown.ItemIndicator>
                            </Dropdown.RadioItem>
                          )}
                        </For>
                      </Dropdown.RadioGroup>
                    </Dropdown.Group>
                    <Dropdown.Group>
                      <Dropdown.Item
                        closeOnSelect={false}
                        onSelect={() => preferences.toggleSortDirection()}
                      >
                        <span class="flex-1">
                          {preferences.sortDirection() === 'asc'
                            ? t('drive.sortDirectionAsc')
                            : t('drive.sortDirectionDesc')}
                        </span>
                        {sortIcon()}
                      </Dropdown.Item>
                      <Dropdown.CheckboxItem
                        checked={preferences.foldersFirst()}
                        onChange={preferences.setFoldersFirst}
                      >
                        <span class="flex-1">{t('drive.foldersFirst')}</span>
                        <Dropdown.ItemIndicator>
                          <CheckIcon class="size-3.5 text-accent" />
                        </Dropdown.ItemIndicator>
                      </Dropdown.CheckboxItem>
                    </Dropdown.Group>
                  </Dropdown.SubContent>
                </Dropdown.Sub>
              </Show>
            </Dropdown.Group>
          </Show>
        </Dropdown.Content>
      </Dropdown>

      <Show when={props.showFilters}>
        <FilterOpener
          open={() => props.onFilterOpenChange(true)}
          close={() => props.onFilterOpenChange(false)}
        />
        <ListFilterDropdown
          label={t('drive.filterFiles')}
          activeCount={filters.activeCount()}
          open={props.filterOpen}
          onOpenChange={props.onFilterOpenChange}
          // Opened from the menu row or F: it drops from the sliders button.
          customTrigger={
            <Dropdown.Trigger
              as="span"
              tabIndex={-1}
              aria-hidden="true"
              data-drive-filter-anchor=""
              class="pointer-events-none absolute top-full right-0 size-0"
              // A closing filter menu hands focus back to the sliders button.
              onFocus={() => trigger?.focus()}
            />
          }
          groups={filters.groups()}
          isSelected={filters.isSelected}
          selectedIds={filters.selectedIds}
          onSelectionChange={filters.setSelected}
          onGroupSelectionChange={filters.setGroupSelection}
          onClear={filters.clear}
          clearLabel={t('drive.clearAllFilters')}
        />
      </Show>
    </>
  );
}

/**
 * While the page offers filters, the navigation header's Filter opens the
 * filter menu (its trigger is hidden, so it registers nothing itself). When
 * filters go away, the menu is closed, so it never comes back open.
 */
function FilterOpener(props: { open: () => void; close: () => void }) {
  registerViewFilter(props.open);
  // The controls menu's Filter row is the page's one filter control.
  registerMenuFilter();
  const { close } = props;
  // After the teardown: a write during it would wake memos being disposed.
  onCleanup(() => queueMicrotask(close));
  return null;
}

const SHARE_SCOPES = [
  { value: 'all', label: 'drive.sharedScopeAll' },
  { value: 'direct', label: 'drive.sharedScopeDirect' },
  { value: 'team_or_channel', label: 'drive.sharedScopeTeamOrChannel' },
] as const satisfies readonly { value: DriveShareScope; label: string }[];

/** The active filters as chips, above the list only while one is on. */
export function DriveActiveFilters() {
  const filters = useDriveFilters();

  // Ids are compared by value, so a chip stays mounted while its group stays
  // active; groups the location doesn't offer (Recent) show no chip.
  const activeGroups = createMemo(() =>
    filters
      .groups()
      .map((group) => group.id)
      .filter((group) =>
        group === 'scope'
          ? !filters.isSelected('scope', 'default')
          : filters.selectedIds(group).length > 0
      )
  );

  return (
    <Show when={activeGroups().length > 0}>
      <div
        role="toolbar"
        aria-label={t('drive.viewOptions')}
        data-testid="drive-filter-bar"
        class="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-1"
      >
        <For each={activeGroups()}>
          {(group) => (
            <span data-testid={`drive-filter-${group}`} class="inline-flex">
              <ConsolidatedFilterChip
                filter={driveFilterChip(filters, group)}
              />
            </span>
          )}
        </For>
        <Show when={filters.activeCount() > 0}>
          <Button variant="ghost" size="xs" onClick={filters.clear}>
            {t('drive.clearAllFilters')}
          </Button>
        </Show>
      </div>
    </Show>
  );
}
