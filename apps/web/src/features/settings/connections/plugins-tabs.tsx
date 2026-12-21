import { cn, TabSelector } from '@ui';
import {
  createContext,
  createMemo,
  For,
  type JSX,
  Show,
  useContext,
} from 'solid-js';

const SelectedTab = createContext<() => string>(() => '');

export type TabDef<T extends string> = {
  value: T;
  label: string;
  /** Shown after the label in muted figures. */
  count?: number;
};

/**
 * The page's tabs with their panels: the `TabSelector` pills with muted
 * counts. Arrow keys, `tabpanel` and `aria-controls` come from the selector.
 * Pass the panels as children, one `PluginsTabs.Panel` per tab.
 */
export function PluginsTabs<T extends string>(props: {
  tabs: TabDef<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  children?: JSX.Element;
}) {
  // One identity per tab list so a count change does not remount the tabs.
  const values = createMemo(() => props.tabs.map((tab) => tab.value));
  return (
    <TabSelector class="flex-col items-stretch gap-3 touch:border-0 touch:bg-transparent touch:p-0">
      <TabSelector.Root
        value={props.value}
        onChange={(value) => {
          const tab = props.tabs.find((tab) => tab.value === value);
          if (tab) props.onChange(tab.value);
        }}
        class="flex min-w-0 flex-col gap-3"
      >
        {/* A few short tabs: they wrap onto a second line on a narrow
            pane rather than hide the last one behind scroll arrows. */}
        <TabSelector.List
          aria-label={props.label}
          class="flex-wrap overflow-x-visible"
        >
          <For each={values()}>
            {(value) => {
              const tab = () => props.tabs.find((tab) => tab.value === value);
              return (
                <TabSelector.Tab value={value}>
                  {tab()?.label}
                  {tab()?.count !== undefined && (
                    <span class={cn('text-ink-extra-muted tabular-nums')}>
                      {tab()?.count}
                    </span>
                  )}
                </TabSelector.Tab>
              );
            }}
          </For>
        </TabSelector.List>
        <SelectedTab.Provider value={() => props.value}>
          {props.children}
        </SelectedTab.Provider>
      </TabSelector.Root>
    </TabSelector>
  );
}

/**
 * The content of one tab. Only the selected tab's panel is mounted, and it
 * leaves with the selection (the selector would wait for an exit animation
 * that this panel has none of).
 */
PluginsTabs.Panel = function PluginsTabsPanel(props: {
  value: string;
  children: JSX.Element;
}) {
  const selected = useContext(SelectedTab);
  return (
    <Show when={selected() === props.value}>
      <TabSelector.Panel value={props.value}>
        {props.children}
      </TabSelector.Panel>
    </Show>
  );
};
