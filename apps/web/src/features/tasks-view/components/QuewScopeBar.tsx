import { quewdClientTaskRows } from '@app/features/quewd-data/model';
import { useQuewdItems } from '@app/features/quewd-data/queries';
import { t } from '@app/lib/i18n';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { Dropdown, Tabs } from '@ui';
import { CheckIcon } from '@ui/icons';
import { batch, createMemo, For, Show } from 'solid-js';
import { TASK_DEFAULT_GROUP_BY } from '../constants';
import {
  type QuewFilter,
  type QuewScope,
  quewFilterOf,
  quewFilterState,
  quewOpenCountLabel,
  quewScopeOf,
  showsQuewScope,
  withQuewScope,
} from '../core/quew-scope';
import { useQuewClientFilter } from '../quew-client-filter';
import { useTasksView } from '../tasks-view-context';

const FILTERS: { value: QuewFilter; label: () => string }[] = [
  { value: 'all', label: () => t('tasks.quewActive') },
  { value: 'late', label: () => t('tasks.quewLate') },
  { value: 'incomplete', label: () => t('tasks.quewIncomplete') },
  { value: 'delivered', label: () => t('tasks.quewDelivered') },
];

/**
 * Whether the list is legacy Quew's (a built-in tab, no saved view, list or
 * board): the Active / Past bar shows, and V2's extra filters and search sit
 * in the ⋯ menu rather than the title row.
 */
export function useShowsQuewScope() {
  const { state } = useTasksView();
  return () => showsQuewScope(state);
}

/** The Quewd client picked in the header, when it is one from quewd.com. */
export function useQuewdClient() {
  const filter = useQuewClientFilter();
  return () => {
    const picked = filter?.client();
    return picked?.source === 'quewd' ? picked : undefined;
  };
}

/**
 * Opens Active or Past, as legacy's tabs do; Active is always the whole of
 * Active, whichever slice was showing.
 */
export function useChooseQuewScope() {
  const { state, setState, setFacets } = useTasksView();
  return (scope: QuewScope) =>
    batch(() => {
      // Late and Incomplete are Active's own slices; another due filter
      // stays.
      const slice = quewFilterOf(state.facets, state.dueDate);
      setFacets(withQuewScope(state.facets, scope));
      if (slice === 'late' || slice === 'incomplete')
        setState('dueDate', undefined);
      // Legacy's Past lists completed, then canceled work, newest first; the
      // due windows belong to Active.
      if (scope === 'past') {
        setState('groupBy', 'status');
        setState('sort', [{ id: 'updated_at' }]);
      } else {
        setState('groupBy', TASK_DEFAULT_GROUP_BY[state.tab]);
        setState('sort', [{ id: 'due_date_earliest' }]);
      }
    });
}

/** Sets one of legacy's status filters; the pair of writes is one change. */
export function useChooseQuewFilter() {
  const { state, setState, setFacets } = useTasksView();
  return (value: QuewFilter) =>
    batch(() => {
      const next = quewFilterState(state.facets, value);
      setFacets(next.facets);
      setState('dueDate', next.dueDate);
    });
}

/**
 * The heading's open count and whether Past has anything: from the Quewd
 * client's own rows when one is picked, from the search results while
 * searching, otherwise from the server's totals for the list's filters.
 * Undefined until known; the last answer stays while the next one loads.
 */
export function useQuewCounts() {
  const { state, source } = useTasksView();
  const quewdClient = useQuewdClient();
  const quewdTasks = useQuewdItems('task');
  const clientRows = (scope: 'active' | 'past') =>
    quewdClientTaskRows(
      quewdTasks.items(),
      quewdClient()?.id,
      scope,
      scope === 'active'
        ? (quewFilterOf(state.facets, state.dueDate) ?? 'all')
        : 'all'
    );
  const open = createMemo<number | undefined>(() => {
    if (quewdClient())
      return quewdTasks.ready() ? clientRows('active').length : undefined;
    if (source.boardSearching?.()) {
      if (source.isLoading()) return undefined;
      const ids = new Set<string>();
      for (const row of source.items())
        if (row.kind === 'entity') ids.add(row.entity.id);
      return ids.size;
    }
    return source.quewTotals?.open();
  });
  const past = createMemo<number | undefined>(() => {
    if (quewdClient())
      return quewdTasks.ready() ? clientRows('past').length : undefined;
    return source.quewTotals?.past();
  });
  return { open, past };
}

/**
 * Legacy Quew's tabs and heading: Active / Past, then the filter shown and
 * "N open tasks". The filter name opens legacy's status filters.
 */
export function QuewScopeBar() {
  const { state } = useTasksView();
  const chooseScope = useChooseQuewScope();
  const chooseFilter = useChooseQuewFilter();
  const counts = useQuewCounts();
  const scope = () => quewScopeOf(state.facets);
  const filter = () => quewFilterOf(state.facets, state.dueDate);
  const tab = () => (scope() === 'past' ? 'past' : 'active');
  // A status or due choice that is none of legacy's filters says so rather
  // than claiming to be Active.
  const filterLabel = () =>
    FILTERS.find((item) => item.value === filter())?.label() ??
    t('tasks.quewFiltered');
  // The radio group does not report a click on the tab already chosen: a
  // click on Active while a slice shows goes back to the whole of Active.
  const onTabsClick = (event: MouseEvent) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement &&
      target.value === 'active' &&
      tab() === 'active' &&
      filter() !== 'all'
    )
      chooseFilter('all');
  };

  return (
    <div
      class="flex shrink-0 flex-col items-center gap-2 px-4 pt-2 pb-1"
      data-quew-scope=""
    >
      {/* Hears a repeat click on Active; the tabs inside are the control. */}
      <div onClick={onTabsClick}>
        <Tabs
          aria-label={t('tasks.quewTabsLabel')}
          value={tab()}
          onChange={chooseScope}
          options={[
            {
              value: 'active',
              label: t('tasks.quewActive'),
              count: filter() === 'all' ? counts.open() : undefined,
            },
            { value: 'past', label: t('tasks.quewPast') },
          ]}
        />
      </div>
      <Show when={tab() === 'active'}>
        <div class="flex w-full max-w-168 items-center gap-2 text-sm">
          <Dropdown placement="bottom-start">
            <Dropdown.Trigger
              variant="ghost"
              size="sm"
              data-quew-status-filter=""
              class="-ml-2 gap-1 text-[15px] font-semibold text-ink"
            >
              {filterLabel()}
              <CaretDownIcon class="size-3.5" />
            </Dropdown.Trigger>
            <Dropdown.Content class="min-w-44">
              <Dropdown.RadioGroup
                value={filter() ?? ''}
                onChange={(value) => chooseFilter(value as QuewFilter)}
              >
                <For each={FILTERS}>
                  {(item) => (
                    <Dropdown.RadioItem value={item.value} closeOnSelect>
                      <span class="flex-1 truncate">{item.label()}</span>
                      <Dropdown.ItemIndicator>
                        <CheckIcon class="size-3.5 text-accent" />
                      </Dropdown.ItemIndicator>
                    </Dropdown.RadioItem>
                  )}
                </For>
              </Dropdown.RadioGroup>
            </Dropdown.Content>
          </Dropdown>
          <Show when={counts.open() !== undefined}>
            <span class="truncate text-ink-muted" data-quew-open-count="">
              {quewOpenCountLabel(counts.open() ?? 0)}
            </span>
          </Show>
        </div>
      </Show>
    </div>
  );
}
