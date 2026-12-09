import { cn } from '@ui';
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
  type JSX,
  Show,
} from 'solid-js';

export type SharePanelTab = {
  value: string;
  label: string | (() => string);
  /** Whether the tab is offered; absent means always. */
  show?: () => boolean;
  /**
   * The tab's content, built once while the tab is offered. Reads of live
   * state belong inside the content's own components, so a change in one
   * place does not rebuild a tab someone is typing in.
   */
  content: () => JSX.Element;
};

/**
 * The Share panel: one card with a title row, a tab strip and the open tab,
 * laid out like quewd.com's share panel. It only arranges what it is given;
 * who can see what stays with the caller's permission calls.
 *
 * Every tab stays mounted while another is open, so a half-typed invite
 * survives a look at who already has access.
 */
export function SharePanel(props: {
  title: JSX.Element;
  tabs: readonly SharePanelTab[];
  /** The open tab. Omit to let the panel track it, starting on the first. */
  value?: string;
  onChange?: (value: string) => void;
  /** Something that belongs to the whole panel, e.g. an error, shown above the open tab. */
  notice?: JSX.Element;
  /** Extra classes for the card, e.g. a width. */
  class?: string;
}) {
  const [own, setOwn] = createSignal<string>();
  const shown = (tab: SharePanelTab) => tab.show?.() ?? true;
  const labelOf = (tab: SharePanelTab) =>
    typeof tab.label === 'function' ? tab.label() : tab.label;
  const offered = createMemo(() => props.tabs.filter(shown));
  const active = createMemo(() => {
    const wanted = props.value ?? own();
    return (
      offered().find((tab) => tab.value === wanted)?.value ??
      offered()[0]?.value
    );
  });
  const select = (value: string) => {
    setOwn(value);
    props.onChange?.(value);
  };
  const uid = createUniqueId();
  const tabId = (tab: SharePanelTab) => `${uid}-tab-${tab.value}`;
  const panelId = (tab: SharePanelTab) => `${uid}-panel-${tab.value}`;
  const tabRefs = new Map<string, HTMLButtonElement>();
  // Arrow keys, Home and End move between tabs and open the one they land on.
  const onTabKeyDown = (event: KeyboardEvent) => {
    const tabs = offered();
    const at = tabs.findIndex((tab) => tab.value === active());
    const next =
      event.key === 'ArrowRight'
        ? (at + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (at - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? tabs.length - 1
              : undefined;
    const target = next === undefined ? undefined : tabs[next];
    if (!target) return;
    event.preventDefault();
    select(target.value);
    tabRefs.get(target.value)?.focus();
  };

  return (
    <div
      class={cn(
        'flex min-h-0 flex-col overflow-hidden rounded-[24px] bg-dialog text-ink elevated-surface',
        props.class
      )}
      data-share-panel
    >
      <div class="flex min-h-12 shrink-0 items-center px-4 text-sm font-medium">
        {props.title}
      </div>
      <Show when={offered().length > 1}>
        <div
          role="tablist"
          aria-label="Share options"
          class="flex h-9 shrink-0 items-stretch gap-1 border-b border-edge-muted px-3"
          onKeyDown={onTabKeyDown}
        >
          <For each={offered()}>
            {(tab) => (
              <button
                type="button"
                role="tab"
                id={tabId(tab)}
                ref={(element) => tabRefs.set(tab.value, element)}
                aria-selected={active() === tab.value}
                aria-controls={panelId(tab)}
                tabIndex={active() === tab.value ? 0 : -1}
                class={cn(
                  'flex items-center border-b-2 px-2 text-sm font-medium hover:text-accent',
                  active() === tab.value
                    ? 'border-accent text-accent'
                    : 'border-transparent text-ink-extra-muted'
                )}
                onClick={() => select(tab.value)}
              >
                {labelOf(tab)}
              </button>
            )}
          </For>
        </div>
      </Show>
      {props.notice}
      <div class="min-h-0 flex-1 overflow-y-auto scrollbar-hidden">
        <For each={props.tabs}>
          {(tab) => (
            <Show when={shown(tab)}>
              <div
                role="tabpanel"
                id={panelId(tab)}
                aria-labelledby={tabId(tab)}
                class={cn(
                  'flex-col',
                  active() === tab.value ? 'flex' : 'hidden'
                )}
              >
                {tab.content()}
              </div>
            </Show>
          )}
        </For>
      </div>
    </div>
  );
}
