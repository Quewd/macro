import { t } from '@app/lib/i18n';
import { TOKENS } from '@core/hotkey/tokens';
import CaretRightIcon from '@icon/system/regular/caret-right.svg';
import SlidersIcon from '@icon/system/regular/sliders-horizontal.svg';
import { Button, Dropdown, Hotkey } from '@ui';
import {
  CheckIcon,
  FilterIcon,
  SearchIcon,
  AgentIcon as SparkleIcon,
} from '@ui/icons';
import { createSignal, For, type JSX, Show } from 'solid-js';
import type { ListControlOption } from './ListDropdowns';

/** One single-choice view option (layout, sort, group) in the page's menu. */
export type PageControlsChoice = {
  label: string;
  value: string;
  options: readonly ListControlOption<string>[];
  onChange: (value: string) => void;
  /** Drawn on the submenu's row. */
  icon?: () => JSX.Element;
  /** The choices sit in the menu itself rather than behind a submenu row. */
  inline?: boolean;
};

export type PageControlsMenuProps = {
  /** Ask iQ about this page. */
  onAskIq?: () => void;
  askIqPending?: boolean;
  /** Filter row: opens the page's own filter menu, which drops from this button. */
  filter?: { label: string; activeCount: number; onOpen: () => void };
  /** Search row: opens the page's search field. */
  onSearch?: () => void;
  searchLabel?: string;
  choices?: readonly PageControlsChoice[];
  /** The page's own extra rows (Dropdown items), after the view options. */
  children?: JSX.Element;
  /** Controlled open state, for a shortcut that opens the menu. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerRef?: (element: HTMLButtonElement) => void;
};

/**
 * A page's view options as one floating dropdown under the title row's
 * sliders button (Assets' menu): Ask iQ, Filter, the layout, sort and group.
 * It lies over the page and moves nothing. Nothing the title row already
 * shows (More, Share, the side panel) and no New belong in it.
 */
export function PageControlsMenu(props: PageControlsMenuProps) {
  const [openState, setOpenState] = createSignal(false);
  const open = () => props.open ?? openState();
  const setOpen = (next: boolean) => {
    setOpenState(next);
    props.onOpenChange?.(next);
  };
  // A row that opens something else (the filter menu, the search field) runs
  // once this menu has handed focus back, so the two never fight over it.
  let after: (() => void) | undefined;
  const runAfterClose = (run: () => void) => () => {
    after = run;
  };
  const inlineChoices = () => (props.choices ?? []).filter((c) => c.inline);
  const subChoices = () => (props.choices ?? []).filter((c) => !c.inline);
  const hasTop = () =>
    Boolean(props.onAskIq || props.filter || props.onSearch);

  return (
    <Dropdown open={open()} onOpenChange={setOpen} placement="bottom-end">
      <Dropdown.Trigger
        as={Button}
        variant="ghost"
        size="icon-sm"
        ref={props.triggerRef}
        class="rounded-full"
        aria-label={t('nav.pageControls')}
        tooltip={t('nav.pageControls')}
        data-page-controls-menu=""
      >
        <SlidersIcon class="size-[18px]" aria-hidden="true" />
      </Dropdown.Trigger>
      <Dropdown.Content
        class="min-w-60 max-w-80"
        data-page-controls-menu-content=""
        onCloseAutoFocus={(event: Event) => {
          const run = after;
          if (!run) return;
          after = undefined;
          event.preventDefault();
          run();
        }}
      >
        <Show when={hasTop()}>
          <Dropdown.Group>
            <Show when={props.onAskIq}>
              {(ask) => (
                <Dropdown.Item
                  data-page-controls-ask-iq=""
                  disabled={props.askIqPending}
                  onSelect={() => ask()()}
                >
                  <SparkleIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="flex-1">{t('entityActions.askQuewd')}</span>
                </Dropdown.Item>
              )}
            </Show>
            <Show when={props.filter}>
              {(filter) => (
                <Dropdown.Item
                  data-page-controls-filter=""
                  onSelect={runAfterClose(() => filter().onOpen())}
                >
                  <FilterIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="flex-1">{filter().label}</span>
                  <Show when={filter().activeCount > 0}>
                    <span class="rounded-full bg-accent/15 px-1.5 text-xs tabular-nums text-ink">
                      {filter().activeCount}
                    </span>
                  </Show>
                  <Hotkey token={TOKENS.soup.filter} theme="subtle" />
                </Dropdown.Item>
              )}
            </Show>
            <Show when={props.onSearch}>
              {(search) => (
                <Dropdown.Item
                  data-page-controls-search=""
                  onSelect={runAfterClose(() => search()())}
                >
                  <SearchIcon class="size-4 shrink-0" aria-hidden="true" />
                  <span class="flex-1">
                    {props.searchLabel ?? t('nav.search')}
                  </span>
                  <Hotkey token={TOKENS.soup.openSearch} theme="subtle" />
                </Dropdown.Item>
              )}
            </Show>
          </Dropdown.Group>
        </Show>

        <For each={inlineChoices()}>
          {(choice, index) => (
            <>
              <Show when={hasTop() || index() > 0}>
                <Dropdown.Separator />
              </Show>
              <Dropdown.Group>
                <Dropdown.RadioGroup
                  value={choice.value}
                  onChange={choice.onChange}
                >
                  <For each={choice.options}>
                    {(option) => <ChoiceRow option={option} />}
                  </For>
                </Dropdown.RadioGroup>
              </Dropdown.Group>
            </>
          )}
        </For>

        <Show when={subChoices().length > 0}>
          <Show when={hasTop() || inlineChoices().length > 0}>
            <Dropdown.Separator />
          </Show>
          <Dropdown.Group>
            <For each={subChoices()}>
              {(choice) => (
                <Dropdown.Sub>
                  <Dropdown.SubTrigger data-page-controls-choice={choice.label}>
                    <Show when={choice.icon}>{(icon) => icon()()}</Show>
                    <span class="flex-1">{choice.label}</span>
                    <span class="truncate text-xs text-ink-muted">
                      {
                        choice.options.find((o) => o.id === choice.value)
                          ?.label
                      }
                    </span>
                    <CaretRightIcon
                      class="size-3.5 shrink-0 text-ink-muted"
                      aria-hidden="true"
                    />
                  </Dropdown.SubTrigger>
                  <Dropdown.SubContent class="min-w-48">
                    <Dropdown.RadioGroup
                      value={choice.value}
                      onChange={choice.onChange}
                    >
                      <For each={choice.options}>
                        {(option) => <ChoiceRow option={option} />}
                      </For>
                    </Dropdown.RadioGroup>
                  </Dropdown.SubContent>
                </Dropdown.Sub>
              )}
            </For>
          </Dropdown.Group>
        </Show>

        <Show when={props.children}>
          <Dropdown.Separator />
          <Dropdown.Group>{props.children}</Dropdown.Group>
        </Show>
      </Dropdown.Content>
    </Dropdown>
  );
}

function ChoiceRow(props: { option: ListControlOption<string> }) {
  return (
    <Dropdown.RadioItem
      closeOnSelect
      value={props.option.id}
      disabled={props.option.disabled}
    >
      <Show when={props.option.icon}>
        {(icon) => (
          <span
            aria-hidden="true"
            class="flex size-4 shrink-0 items-center justify-center"
          >
            {icon()()}
          </span>
        )}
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
 * The hidden anchor a page's own filter menu drops from, at the sliders
 * button. Pass it as the filter dropdown's `customTrigger`; a closing filter
 * menu hands focus back to the sliders button.
 */
export function PageControlsAnchor(props: {
  focusTrigger: () => void;
}) {
  return (
    <Dropdown.Trigger
      as="span"
      tabIndex={-1}
      aria-hidden="true"
      data-page-controls-anchor=""
      class="pointer-events-none absolute top-full right-0 size-0"
      onFocus={() => props.focusTrigger()}
    />
  );
}
