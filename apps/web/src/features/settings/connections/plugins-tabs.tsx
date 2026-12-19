import { cn } from '@ui';
import { For, type JSX } from 'solid-js';

export type TabDef<T extends string> = {
  value: T;
  label: string;
  /** Shown after the label in muted figures. */
  count?: number;
};

/** The page's tabs: text with muted counts, the chosen one on a soft pill. */
export function PluginsTabs<T extends string>(props: {
  tabs: TabDef<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  trailing?: JSX.Element;
}) {
  return (
    <div class="flex items-center justify-between gap-3">
      <div
        role="tablist"
        aria-label={props.label}
        class="flex min-w-0 items-center gap-1 overflow-x-auto"
      >
        <For each={props.tabs}>
          {(tab) => (
            <button
              type="button"
              role="tab"
              aria-selected={props.value === tab.value}
              onClick={() => props.onChange(tab.value)}
              class={cn(
                'inline-flex h-8 touch:min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent',
                props.value === tab.value
                  ? 'bg-ink/8 text-ink'
                  : 'text-ink-muted hover:bg-ink/4 hover:text-ink'
              )}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span class="text-ink-extra-muted">{tab.count}</span>
              )}
            </button>
          )}
        </For>
      </div>
      {props.trailing}
    </div>
  );
}
