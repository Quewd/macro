import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { Dropdown, Tabs } from '@ui';
import { CheckIcon } from '@ui/icons';
import { createMemo, For, Show } from 'solid-js';
import { BUILT_IN_TASK_TABS, TASK_DEFAULT_GROUP_BY } from '../constants';
import {
  type QuewFilter,
  type QuewScope,
  quewFilterOf,
  quewFilterState,
  quewOpenCount,
  quewOpenCountLabel,
  quewScopeOf,
  withQuewScope,
} from '../core/quew-scope';
import { useTasksView } from '../tasks-view-context';

const FILTERS: { value: QuewFilter; label: string }[] = [
  { value: 'all', label: 'Active' },
  { value: 'late', label: 'Late' },
  { value: 'incomplete', label: 'Incomplete' },
  { value: 'delivered', label: 'Delivered' },
];

/**
 * Whether the list is legacy Quew's (a built-in tab, no saved view): the
 * Active / Past bar shows, and V2's extra filters and search sit in the ⋯
 * menu rather than the title row.
 */
export function useShowsQuewScope() {
  const { state } = useTasksView();
  return () =>
    !state.savedViewActive &&
    BUILT_IN_TASK_TABS.some((tab) => tab.id === state.tab);
}

/**
 * Legacy Quew's tabs and heading: Active / Past, then the filter shown and
 * "N open tasks". The filter name opens legacy's status filters.
 */
/** Opens Active or Past, as legacy's tabs do. */
export function useChooseQuewScope() {
  const { state, setState, setFacets } = useTasksView();
  return (scope: QuewScope) => {
    setFacets(withQuewScope(state.facets, scope));
    setState('dueDate', undefined);
    // Legacy's Past lists completed, then canceled work; Active keeps the
    // tab's own grouping (the due windows).
    setState(
      'groupBy',
      scope === 'past' ? 'status' : TASK_DEFAULT_GROUP_BY[state.tab]
    );
  };
}

export function QuewScopeBar() {
  const { state, setState, setFacets, source } = useTasksView();
  const chooseScope = useChooseQuewScope();
  const scope = () => quewScopeOf(state.facets);
  const filter = () => quewFilterOf(state.facets, state.dueDate);
  // Late, Incomplete and Delivered are slices of Active.
  const tab = () =>
    scope() === 'past' ? 'past' : filter() ? 'active' : scope();
  const openCount = createMemo(() =>
    quewOpenCount(source.boardRows?.() ?? source.items(), state.groupBy)
  );
  const chooseFilter = (value: QuewFilter) => {
    const next = quewFilterState(state.facets, value);
    setFacets(next.facets);
    setState('dueDate', next.dueDate);
  };

  return (
    <div
      class="flex shrink-0 flex-col items-center gap-2 px-4 pt-[calc(var(--mobile-content-inset-top,0px)+0.5rem)] pb-1"
      data-quew-scope=""
    >
      <Tabs
        aria-label="Quewd"
        value={tab()}
        onChange={chooseScope}
        options={[
          {
            value: 'active',
            label: 'Active',
            count:
              filter() === 'all' && !source.isLoading()
                ? openCount()
                : undefined,
          },
          { value: 'past', label: 'Past' },
        ]}
      />
      <Show when={tab() === 'active'}>
        <div class="flex w-full max-w-168 items-center gap-2 text-sm">
          <Dropdown placement="bottom-start">
            <Dropdown.Trigger
              variant="ghost"
              size="sm"
              aria-label="Filter Quewd"
              data-quew-status-filter=""
              class="-ml-2 gap-1 text-[15px] font-semibold text-ink"
            >
              {FILTERS.find((item) => item.value === filter())?.label ??
                'Active'}
              <CaretDownIcon class="size-3.5" />
            </Dropdown.Trigger>
            <Dropdown.Content class="min-w-44">
              <Dropdown.RadioGroup
                value={filter()}
                onChange={(value) => chooseFilter(value as QuewFilter)}
              >
                <For each={FILTERS}>
                  {(item) => (
                    <Dropdown.RadioItem value={item.value} closeOnSelect>
                      <span class="flex-1 truncate">{item.label}</span>
                      <Dropdown.ItemIndicator>
                        <CheckIcon class="size-3.5 text-accent" />
                      </Dropdown.ItemIndicator>
                    </Dropdown.RadioItem>
                  )}
                </For>
              </Dropdown.RadioGroup>
            </Dropdown.Content>
          </Dropdown>
          <Show when={!source.isLoading()}>
            <span class="truncate text-ink-muted" data-quew-open-count="">
              {quewOpenCountLabel(openCount())}
            </span>
          </Show>
        </div>
      </Show>
    </div>
  );
}
