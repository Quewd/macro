import '@fontsource-variable/inter';
import '@app/index.css';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import { useHotkeyDOMScope } from '@core/hotkey/hotkeys';
import GanttIcon from '@icon/system/regular/chart-gantt.svg';
import BoardIcon from '@icon/system/regular/kanban.svg';
import ListIcon from '@icon/system/regular/list-bullets.svg';
import { Button } from '@ui';
import { CalendarIcon, FilterIcon, SortIcon } from '@ui/icons';
import { createSignal, For, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { ListFilterDropdown } from '../ListDropdowns';
import { ListHeader, ListHeaderSearch } from '../ListHeader';
import { PageControlsAnchor, PageControlsMenu } from '../page-controls-menu';
import { ViewCreateButton } from '../ViewCreateButton';
import { ViewShell } from '../ViewShell';

/**
 * The real title row (ViewShell's TopBar with its Share and sliders) over a
 * task list, with the Quew page's view options in `PageControlsMenu`.
 * `?legacy` keeps a page that still hands the row loose controls (the old
 * panel), to check it too floats and moves nothing.
 */
const legacy = new URLSearchParams(location.search).has('legacy');
const TASKS = [
  'Cut the promo to 30s',
  'Send v2 to the client',
  'Pick music for the reel',
  'Fix captions on clip 3',
  'Upload finals to Assets',
  'Book the voice session',
  'Review thumbnails',
  'Export 9:16 versions',
];

function Page() {
  const [attachHotkeys, hotkeyScope] = useHotkeyDOMScope('split-1');
  const panel = {
    handle: { id: 'split-1', isFirst: () => true, isPopover: () => false },
    isPanelActive: () => true,
    splitHotkeyScope: hotkeyScope,
  } as unknown as SplitPanelContextType;
  const [layout, setLayout] = createSignal('list');
  const [sort, setSort] = createSignal('updated_at');
  const [group, setGroup] = createSignal('status');
  const [search, setSearch] = createSignal('');
  const [filterOpen, setFilterOpen] = createSignal(false);
  const [asked, setAsked] = createSignal(0);
  const [selected, setSelected] = createSignal<string[]>([]);
  let trigger: HTMLButtonElement | undefined;
  let focusSearch: (() => void) | undefined;
  const searchField = () => (
    <ListHeaderSearch
      hideTrigger={!legacy}
      label="Search Quews"
      value={search()}
      onValueChange={setSearch}
      registerFocus={(focus) => {
        focusSearch = focus;
      }}
    />
  );
  return (
    <SplitPanelContext.Provider value={panel}>
      <div ref={attachHotkeys} class="h-screen w-full bg-panel text-ink">
        <ViewShell.Root main={{ preferredWidth: 640 }}>
          <ViewShell.Main>
            <Show
              when={!legacy}
              fallback={
                <ListHeader title={<span class="text-sm">quewd</span>}>
                  <Button
                    variant="ghost"
                    size="icon-md"
                    aria-label="Filter tasks"
                  >
                    <FilterIcon class="size-4" />
                  </Button>
                  <Button variant="ghost" size="icon-md" aria-label="List">
                    <ListIcon class="size-4" />
                  </Button>
                  <ViewCreateButton aria-label="New task" onClick={() => {}} />
                  {searchField()}
                </ListHeader>
              }
            >
              <ListHeader
                title={<span class="text-sm">quewd</span>}
                menu={
                  <>
                    <PageControlsMenu
                      triggerRef={(element) => (trigger = element)}
                      onAskIq={() => setAsked((n) => n + 1)}
                      filter={{
                        label: 'Filter tasks',
                        activeCount: selected().length,
                        onOpen: () => setFilterOpen(true),
                      }}
                      onSearch={() => focusSearch?.()}
                      searchLabel="Search Quews"
                      choices={[
                        {
                          label: 'Layout',
                          value: layout(),
                          onChange: setLayout,
                          inline: true,
                          options: [
                            {
                              id: 'list',
                              label: 'List',
                              icon: () => <ListIcon class="size-4" />,
                            },
                            {
                              id: 'board',
                              label: 'Board',
                              icon: () => <BoardIcon class="size-4" />,
                            },
                            {
                              id: 'gantt',
                              label: 'Timeline',
                              icon: () => <GanttIcon class="size-4" />,
                            },
                            {
                              id: 'calendar',
                              label: 'Calendar',
                              icon: () => <CalendarIcon class="size-4" />,
                            },
                          ],
                        },
                        {
                          label: 'Sort',
                          value: sort(),
                          onChange: setSort,
                          icon: () => <SortIcon class="size-4" />,
                          options: [
                            { id: 'updated_at', label: 'Updated' },
                            { id: 'due_date', label: 'Due date' },
                            { id: 'priority', label: 'Priority' },
                          ],
                        },
                        {
                          label: 'Group',
                          value: group(),
                          onChange: setGroup,
                          options: [
                            { id: 'status', label: 'Status' },
                            { id: 'assignee', label: 'Assignee' },
                            { id: 'none', label: 'No grouping' },
                          ],
                        },
                      ]}
                    />
                    <span class="relative">
                      <ListFilterDropdown
                        label="Filter tasks"
                        activeCount={selected().length}
                        open={filterOpen()}
                        onOpenChange={setFilterOpen}
                        customTrigger={
                          <PageControlsAnchor
                            focusTrigger={() => trigger?.focus()}
                          />
                        }
                        groups={[
                          {
                            id: 'status',
                            label: 'Status',
                            options: [
                              { id: 'todo', label: 'To do' },
                              { id: 'done', label: 'Done' },
                            ],
                          },
                        ]}
                        isSelected={(_group, id) => selected().includes(id)}
                        onSelectionChange={(_group, id, on) =>
                          setSelected((ids) =>
                            on ? [...ids, id] : ids.filter((x) => x !== id)
                          )
                        }
                        onClear={() => setSelected([])}
                      />
                    </span>
                  </>
                }
              >
                {searchField()}
              </ListHeader>
            </Show>
            <div data-state class="sr-only">
              {`layout=${layout()} sort=${sort()} group=${group()} asked=${asked()} search=${search()}`}
            </div>
            <ul class="flex flex-col">
              <For each={TASKS}>
                {(task, index) => (
                  <li
                    data-task-row={index()}
                    class="flex h-11 items-center gap-3 border-edge border-b px-4 text-sm"
                  >
                    <span class="size-4 rounded-full border border-edge" />
                    {task}
                  </li>
                )}
              </For>
            </ul>
          </ViewShell.Main>
        </ViewShell.Root>
      </div>
    </SplitPanelContext.Provider>
  );
}

render(() => <Page />, document.getElementById('root')!);
