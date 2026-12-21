// The two task Sort menus, each fed by the real `taskSortOptions` the way the
// page feeds them: desktop, the sliders (PageControlsMenu) Sort submenu as
// DesktopTasksControls builds it; phone (`?phone`), the "Task list controls"
// sheet's Sort section as TasksFilterDrawer builds it.
import '@fontsource-variable/inter';
import '@app/index.css';
import { MobileFilterDrawer } from '@app/components/view-shell/MobileFilterDrawer';
import { PageControlsMenu } from '@app/components/view-shell/page-controls-menu';
import { MobileDrawer } from '@components/app/mobile/MobileDrawer';
import {
  SplitPanelContext,
  type SplitPanelContextType,
} from '@components/app/split-layout/context';
import { useHotKeyRoot, useHotkeyDOMScope } from '@core/hotkey/hotkeys';
import { SortIcon } from '@ui/icons';
import { createSignal, For, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { taskSortOptions } from '../constants';

const phone = new URLSearchParams(location.search).has('phone');

function Page() {
  useHotKeyRoot();
  const [attachHotkeys, hotkeyScope] = useHotkeyDOMScope('split-1');
  const panel = {
    handle: { id: 'split-1', isFirst: () => true, isPopover: () => false },
    isPanelActive: () => true,
    splitHotkeyScope: hotkeyScope,
  } as unknown as SplitPanelContextType;
  const [sort, setSort] = createSignal('due_date_earliest');
  const [open, setOpen] = createSignal(false);
  return (
    <SplitPanelContext.Provider value={panel}>
      <div ref={attachHotkeys} class="h-screen w-full bg-panel p-4 text-ink">
        <Show
          when={phone}
          fallback={
            <div class="flex justify-end">
              <PageControlsMenu
                askIq={{ instructions: 'fixture' }}
                choices={[
                  {
                    key: 'sort',
                    label: 'Sort',
                    value: sort(),
                    options: taskSortOptions(true),
                    onChange: setSort,
                    icon: () => <SortIcon class="size-4 shrink-0" />,
                  },
                ]}
              />
            </div>
          }
        >
          <MobileFilterDrawer
            open={open()}
            onOpenChange={setOpen}
            triggerLabel="Open task filters"
            label="Task list controls"
            activeCount={0}
            onClear={() => {}}
          >
            <MobileDrawer.Label id="task-sort-label" class="pt-4">
              Sort
            </MobileDrawer.Label>
            <MobileDrawer.Section
              role="radiogroup"
              aria-labelledby="task-sort-label"
            >
              <For each={taskSortOptions(true)}>
                {(option) => (
                  <MobileFilterDrawer.Option
                    selectionMode="single"
                    checked={sort() === option.id}
                    onChange={() => setSort(option.id)}
                  >
                    {option.label}
                  </MobileFilterDrawer.Option>
                )}
              </For>
            </MobileDrawer.Section>
          </MobileFilterDrawer>
        </Show>
      </div>
    </SplitPanelContext.Provider>
  );
}

render(() => <Page />, document.getElementById('root') as HTMLElement);
