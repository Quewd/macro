import {
  type ListControlOption,
  ListFilterDropdown,
  useViewControlHotkeys,
} from '@app/components/view-shell';
import { PanelFilterTrigger } from '@app/components/view-shell/PanelFilterTrigger';
import { ASK_IQ_INSTRUCTIONS } from '@app/components/view-shell/page-controls-ask-iq';
import {
  PageControlsAnchor,
  type PageControlsApi,
  type PageControlsChoice,
  PageControlsMenu,
} from '@app/components/view-shell/page-controls-menu';
import { registerViewFilter } from '@app/components/view-shell/view-filter-opener';
import { t } from '@app/lib/i18n';
import { HeaderActionGroup } from '@components/app/HeaderActionGroup';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import GanttIcon from '@icon/system/regular/chart-gantt.svg';
import BoardIcon from '@icon/system/regular/kanban.svg';
import ListIcon from '@icon/system/regular/list-bullets.svg';
import SlidersIcon from '@icon/system/regular/sliders-horizontal.svg';
import GroupIcon from '@icon/system/regular/stack.svg';
import UsersIcon from '@icon/system/regular/users.svg';
import { useStartDateEnabled } from '@property/hooks/useStartDateEnabled';
import { Button, ButtonGroup, cn, Dropdown } from '@ui';
import { tourTarget } from '@ui/components/Tour';
import { CalendarIcon, CheckIcon, SearchIcon, SortIcon } from '@ui/icons';
import { createSignal, For, Show } from 'solid-js';
import { taskGroupOptions, taskSortOptions } from '../constants';
import { TASK_BOARD_GROUP_OPTIONS } from '../core/task-board';
import { useTaskFilters } from '../filters/use-task-filters';
import { useTasksView } from '../tasks-view-context';
import { TASKS_TOUR } from '../tour';
import type { TaskGroupBy, TaskSortId, TasksViewState } from '../types';
import { QuewFilterMenu } from './QuewFilterMenu';
import { TasksFilterDrawer } from './TasksFilterDrawer';
import { TaskDueDateRangeDialog } from './task-due-date-range-dialog';

type TaskLayout = TasksViewState['layout'];

export type TasksControlsProps = {
  /** On touch, the filter trigger sits in an in-flow header row. */
  inline?: boolean;
  /** Hides the layout switch (List, Calendar) when the header has no room. */
  hideLayout?: boolean;
  /** Hides the view options (sort, group) when the header has no room. */
  hideViewOptions?: boolean;
};

export function TasksControls(props: TasksControlsProps) {
  return (
    <Show
      when={!isTouchDevice()}
      fallback={<TasksFilterDrawer inline={props.inline} />}
    >
      <DesktopTasksControls
        hideLayout={props.hideLayout}
        hideViewOptions={props.hideViewOptions}
      />
    </Show>
  );
}

/** The task filters, under the side panel's Filter icon. */
export function TasksPanelFilter() {
  const filters = useTaskFilters();
  return (
    <>
      <ListFilterDropdown
        label="Filter tasks"
        customTrigger={
          <PanelFilterTrigger
            label="Filter tasks"
            activeCount={filters.activeCount()}
          />
        }
        groups={filters.groups()}
        isSelected={filters.isSelected}
        selectedIds={filters.selectedIds}
        onSelectionChange={filters.setSelected}
        onClear={filters.clear}
        aiFilter={{
          placeholder: 'Filter with AI…',
          onSubmit: filters.applyDescription,
        }}
      />
      <TaskDueDateRangeDialog
        value={filters.customRange()}
        onChange={filters.setCustomRange}
        onApply={filters.applyCustomRange}
      />
    </>
  );
}

function DesktopTasksControls(
  props: Pick<TasksControlsProps, 'hideLayout' | 'hideViewOptions'>
) {
  const startDates = useStartDateEnabled();
  const panel = useSplitPanelOrThrow();
  const { state, setPrimarySort, setState, ganttEnabled } = useTasksView();
  const filters = useTaskFilters();
  const [openMenu, setOpenMenu] = createSignal<'filters' | 'viewOptions'>();
  let filterTrigger: HTMLButtonElement | undefined;
  let viewOptionsTrigger: HTMLButtonElement | undefined;

  const handleMenuOpenChange =
    (menu: 'filters' | 'viewOptions') => (open: boolean) => {
      setOpenMenu((current) => {
        if (open) return menu;
        return current === menu ? undefined : current;
      });
    };
  const isSearching = () => !!state.search.trim();

  useViewControlHotkeys({
    scopeId: panel.splitHotkeyScope,
    enabled: panel.isPanelActive,
    filter: {
      description: 'Filter tasks',
      run: () => {
        if (!filterTrigger) return false;

        setOpenMenu('filters');
        return true;
      },
    },
    sort: {
      description: 'Sort tasks',
      // Sort now lives inside the view-options menu; the hotkey opens that menu.
      condition: () => !props.hideViewOptions,
      run: () => {
        if (!viewOptionsTrigger) return false;

        setOpenMenu('viewOptions');
        return true;
      },
    },
  });

  const primarySort = () => state.sort[0]?.id ?? 'updated_at';

  const groupOptions = () => {
    if (state.layout !== 'board') {
      return taskGroupOptions(startDates());
    }

    return TASK_BOARD_GROUP_OPTIONS;
  };

  const layoutOptions = (): ListControlOption<TaskLayout>[] => {
    const options: ListControlOption<TaskLayout>[] = [
      {
        id: 'list',
        label: t('viewMenus.layoutList'),
        icon: () => <ListIcon class="size-3.5" />,
      },
      {
        id: 'board',
        label: t('viewMenus.layoutBoard'),
        icon: () => <BoardIcon class="size-3.5" />,
      },
    ];
    if (ganttEnabled()) {
      options.push({
        id: 'gantt',
        label: t('viewMenus.layoutGantt'),
        icon: () => <GanttIcon class="size-3.5" />,
      });
    }
    options.push({
      id: 'calendar',
      label: t('viewMenus.layoutCalendar'),
      icon: () => <CalendarIcon class="size-3.5" />,
    });
    return options;
  };

  // Layout, sort, and group fold into one "View options" island; only List and
  // Calendar stay visible in the bar, with Board/Gantt demoted into the menu.
  const viewSections = (): ViewOptionsSection[] => {
    const sections: ViewOptionsSection[] = [
      {
        label: t('viewMenus.layout'),
        value: state.layout,
        options: layoutOptions(),
        onChange: (value) => setState('layout', value as TaskLayout),
      },
    ];
    if (!isSearching()) {
      sections.push({
        label: t('viewMenus.sort'),
        value: primarySort(),
        options: taskSortOptions(startDates()),
        onChange: (value) => setPrimarySort(value as TaskSortId),
      });
    }
    sections.push({
      label: t('viewMenus.group'),
      value: state.groupBy,
      options: groupOptions(),
      onChange: (value) => setState('groupBy', value as TaskGroupBy),
    });
    return sections;
  };

  return (
    <>
      <HeaderActionGroup label="Task filters" size="md">
        <div class="shrink-0" ref={tourTarget(TASKS_TOUR.filter)}>
          <ListFilterDropdown
            grouped
            size={filters.activeCount() ? 'md' : 'icon-md'}
            label="Filter tasks"
            activeCount={filters.activeCount()}
            groups={filters.groups()}
            open={openMenu() === 'filters'}
            onOpenChange={handleMenuOpenChange('filters')}
            triggerRef={(element) => (filterTrigger = element)}
            isSelected={filters.isSelected}
            selectedIds={filters.selectedIds}
            onSelectionChange={filters.setSelected}
            onClear={filters.clear}
            aiFilter={{
              placeholder: 'Filter with AI…',
              onSubmit: filters.applyDescription,
            }}
          />
        </div>
      </HeaderActionGroup>
      {/* Wrappers the header's row keeps, so hiding a group never adds or removes a child. */}
      <div class={cn('contents', props.hideLayout && 'hidden')}>
        <HeaderActionGroup label="Task layout" size="md">
          <ButtonGroup.Button
            aria-label={t('viewMenus.layoutList')}
            tooltip={t('viewMenus.layoutList')}
            variant="ghost"
            size="icon-md"
            aria-pressed={state.layout === 'list'}
            onClick={() => setState('layout', 'list')}
          >
            <ListIcon class="size-4" />
          </ButtonGroup.Button>
          <ButtonGroup.Button
            aria-label={t('viewMenus.layoutCalendar')}
            tooltip={t('viewMenus.layoutCalendar')}
            variant="ghost"
            size="icon-md"
            aria-pressed={state.layout === 'calendar'}
            onClick={() => setState('layout', 'calendar')}
          >
            <CalendarIcon class="size-4" />
          </ButtonGroup.Button>
        </HeaderActionGroup>
      </div>
      <div class={cn('contents', props.hideViewOptions && 'hidden')}>
        <HeaderActionGroup label="Task view options" size="md">
          <TaskViewOptionsDropdown
            grouped
            sections={viewSections()}
            open={openMenu() === 'viewOptions'}
            onOpenChange={handleMenuOpenChange('viewOptions')}
            triggerRef={(element) => (viewOptionsTrigger = element)}
          />
        </HeaderActionGroup>
      </div>
      <TaskDueDateRangeDialog
        value={filters.customRange()}
        onChange={filters.setCustomRange}
        onApply={filters.applyCustomRange}
      />
    </>
  );
}

type ViewOptionsSection = {
  label: string;
  value: string;
  options: ListControlOption<string>[];
  onChange: (value: string) => void;
};

function ViewOptionRadio(props: { option: ListControlOption<string> }) {
  return (
    <Dropdown.RadioItem
      closeOnSelect
      value={props.option.id}
      disabled={props.option.disabled}
    >
      <Show when={props.option.icon}>
        <span
          aria-hidden="true"
          class="flex size-3.5 shrink-0 items-center justify-center"
        >
          {props.option.icon?.()}
        </span>
      </Show>
      <span class="flex-1">
        {props.option.content?.() ?? props.option.label}
      </span>
      <Dropdown.ItemIndicator>
        <CheckIcon class="size-3.5 text-accent" />
      </Dropdown.ItemIndicator>
    </Dropdown.RadioItem>
  );
}

/**
 * One "View options" island: the list's layout, sort, and group choices folded
 * behind a single sliders button so the header stays one quiet row. Filter
 * keeps its own island beside it (multi-select plus the AI box).
 */
function TaskViewOptionsDropdown(props: {
  grouped?: boolean;
  sections: ViewOptionsSection[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerRef?: (element: HTMLButtonElement) => void;
}) {
  return (
    <Dropdown
      open={props.open}
      onOpenChange={props.onOpenChange}
      placement="bottom-end"
    >
      <Dropdown.Trigger
        aria-label={t('viewMenus.viewOptions')}
        tooltip={t('viewMenus.viewOptions')}
        as={props.grouped ? ButtonGroup.Button : Button}
        ref={props.triggerRef}
        variant="ghost"
        size="icon-md"
      >
        <SlidersIcon class="size-4" />
      </Dropdown.Trigger>
      <Dropdown.Content class="min-w-44">
        <For each={props.sections}>
          {(section, index) => (
            <>
              <Show when={index() > 0}>
                <Dropdown.Separator />
              </Show>
              <Dropdown.Group>
                <Dropdown.GroupLabel>{section.label}</Dropdown.GroupLabel>
                <Dropdown.RadioGroup
                  value={section.value}
                  onChange={section.onChange}
                >
                  <For each={section.options}>
                    {(option) => <ViewOptionRadio option={option} />}
                  </For>
                </Dropdown.RadioGroup>
              </Dropdown.Group>
            </>
          )}
        </For>
      </Dropdown.Content>
    </Dropdown>
  );
}

/**
 * The task list's view options as the title row's one floating menu: Ask iQ,
 * Filter, the layout, then Sort and Group. Filter drops its own menu from the
 * same sliders button. No New and no Search: the side panel has them.
 */
export function TasksControlsMenu(props: {
  /**
   * On legacy Quew's list: V2's whose / project / time / due / client menu
   * and the search field open from here instead of the title row.
   */
  quew?: { search: () => void };
}) {
  const startDates = useStartDateEnabled();
  const panel = useSplitPanelOrThrow();
  const { state, setPrimarySort, setState, ganttEnabled } = useTasksView();
  const filters = useTaskFilters();
  const [filterOpen, setFilterOpen] = createSignal(false);
  let menu: PageControlsApi | undefined;
  const isSearching = () => !!state.search.trim();
  registerViewFilter(() => setFilterOpen(true));

  useViewControlHotkeys({
    scopeId: panel.splitHotkeyScope,
    enabled: panel.isPanelActive,
    filter: {
      description: 'Filter tasks',
      run: () => {
        setFilterOpen(true);
        return true;
      },
    },
    sort: {
      description: 'Sort tasks',
      condition: () => !isSearching(),
      run: () => {
        if (!menu) return false;
        menu.openChoice('sort');
        return true;
      },
    },
  });

  const layoutOptions = (): ListControlOption<string>[] => {
    const options: ListControlOption<string>[] = [
      {
        id: 'list',
        label: t('viewMenus.layoutList'),
        icon: () => <ListIcon class="size-4" />,
      },
      {
        id: 'board',
        label: t('viewMenus.layoutBoard'),
        icon: () => <BoardIcon class="size-4" />,
      },
    ];
    if (ganttEnabled()) {
      options.push({
        id: 'gantt',
        label: t('viewMenus.layoutGantt'),
        icon: () => <GanttIcon class="size-4" />,
      });
    }
    options.push({
      id: 'calendar',
      label: t('viewMenus.layoutCalendar'),
      icon: () => <CalendarIcon class="size-4" />,
    });
    return options;
  };

  const choices = (): PageControlsChoice[] => {
    const list: PageControlsChoice[] = [
      {
        key: 'layout',
        label: t('viewMenus.layout'),
        value: state.layout,
        options: layoutOptions(),
        onChange: (value) => setState('layout', value as TaskLayout),
        inline: true,
      },
    ];
    if (!isSearching()) {
      list.push({
        key: 'sort',
        label: t('viewMenus.sort'),
        value: state.sort[0]?.id ?? 'updated_at',
        options: taskSortOptions(startDates()),
        onChange: (value) => setPrimarySort(value as TaskSortId),
        icon: () => <SortIcon class="size-4 shrink-0" aria-hidden="true" />,
      });
    }
    list.push({
      key: 'group',
      label: t('viewMenus.group'),
      value: state.groupBy,
      options:
        state.layout === 'board'
          ? TASK_BOARD_GROUP_OPTIONS
          : taskGroupOptions(startDates()),
      onChange: (value) => setState('groupBy', value as TaskGroupBy),
      icon: () => <GroupIcon class="size-4 shrink-0" aria-hidden="true" />,
    });
    return list;
  };

  let trigger: HTMLButtonElement | undefined;
  return (
    <>
      <PageControlsMenu
        api={(api) => {
          menu = api;
        }}
        triggerRef={(element) => {
          trigger = element;
          // The tour's Filter step points at the button that holds Filter.
          tourTarget(TASKS_TOUR.filter)(element);
        }}
        askIq={{
          instructions: ASK_IQ_INSTRUCTIONS.tasks,
          query: () => state.search,
        }}
        filter={{
          activeCount: filters.activeCount(),
          onOpen: () => setFilterOpen(true),
        }}
        choices={choices()}
        linked={
          props.quew
            ? [
                {
                  label: t('viewMenus.quewFilter'),
                  icon: () => (
                    <UsersIcon class="size-4 shrink-0" aria-hidden="true" />
                  ),
                  control: <QuewFilterMenu chip={false} />,
                },
              ]
            : undefined
        }
        actions={
          props.quew
            ? [
                {
                  label: t('viewMenus.quewSearch'),
                  icon: () => (
                    <SearchIcon class="size-4 shrink-0" aria-hidden="true" />
                  ),
                  run: props.quew.search,
                },
              ]
            : undefined
        }
      />
      <span class="relative">
        <ListFilterDropdown
          label={t('viewMenus.filter')}
          activeCount={filters.activeCount()}
          groups={filters.groups()}
          open={filterOpen()}
          onOpenChange={setFilterOpen}
          customTrigger={
            <PageControlsAnchor focusTrigger={() => trigger?.focus()} />
          }
          isSelected={filters.isSelected}
          selectedIds={filters.selectedIds}
          onSelectionChange={filters.setSelected}
          onClear={filters.clear}
          aiFilter={{
            placeholder: t('viewMenus.filterWithAi'),
            onSubmit: filters.applyDescription,
          }}
        />
      </span>
      <TaskDueDateRangeDialog
        value={filters.customRange()}
        onChange={filters.setCustomRange}
        onApply={filters.applyCustomRange}
      />
    </>
  );
}
