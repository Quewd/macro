import { t } from '@app/lib/i18n';
import { TOKENS } from '@core/hotkey/tokens';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretRightIcon from '@icon/system/regular/caret-right.svg';
import SlidersIcon from '@icon/system/regular/sliders-horizontal.svg';
import GroupIcon from '@icon/system/regular/stack.svg';
import { Button, Dropdown, Hotkey } from '@ui';
import {
  CheckIcon,
  FilterIcon,
  SortIcon,
  AgentIcon as SparkleIcon,
} from '@ui/icons';
import {
  createEffect,
  createSignal,
  For,
  type JSX,
  onMount,
  Show,
} from 'solid-js';
import type { ListControlOption } from './ListDropdowns';
import { registerMenuFilter } from './view-filter-opener';

/** One single-choice view option (layout, sort, group) in the page's menu. */
export type PageControlsChoice = {
  /** Names the choice for `openChoice` (a shortcut that opens Sort). */
  key?: string;
  label: string;
  value: string;
  options: readonly ListControlOption<string>[];
  onChange: (value: string) => void;
  /** Drawn on the submenu's row. */
  icon?: () => JSX.Element;
  /** The choices sit in the menu itself rather than behind a submenu row. */
  inline?: boolean;
};

/** Sort and Group rows carry their icon on every page. */
const CHOICE_ICONS: Record<string, (() => JSX.Element) | undefined> = {
  sort: () => <SortIcon class="size-4 shrink-0" aria-hidden="true" />,
  group: () => <GroupIcon class="size-4 shrink-0" aria-hidden="true" />,
};

/**
 * A row that opens one of the page's own menus (its filters, its saved
 * views) from the sliders button. The control is the page's usual dropdown,
 * kept out of sight at the button: its menu drops from there.
 */
export type PageControlsLinked = {
  label: string;
  icon?: () => JSX.Element;
  /** Shown as a count on the row (active filters). */
  count?: number;
  control: JSX.Element;
};

export type PageControlsApi = {
  open: () => void;
  /** Opens the menu with one choice's submenu open (`s` opens Sort). */
  openChoice: (key: string) => void;
  focusTrigger: () => void;
};

export type PageControlsMenuProps = {
  /** Ask iQ, as Assets' menu: a new iQ session told what this page is. */
  askIq?: { instructions: string; query?: () => string };
  /**
   * Filter row. `onOpen` opens a filter menu the page anchors with
   * `PageControlsAnchor`; `control` is the page's own filter dropdown.
   */
  filter?: {
    activeCount: number;
    onOpen?: () => void;
    control?: JSX.Element;
  };
  choices?: readonly PageControlsChoice[];
  /** The page's other menus, each behind a row. */
  linked?: readonly PageControlsLinked[];
  /** The page's own extra rows (Dropdown items), after the view options. */
  children?: JSX.Element;
  /** Rows that act once the menu has closed and handed focus back (Search). */
  actions?: readonly {
    label: string;
    icon?: () => JSX.Element;
    run: () => void;
  }[];
  api?: (api: PageControlsApi) => void;
  triggerRef?: (element: HTMLButtonElement) => void;
};

/** Opens a control's own trigger: a menu trigger by keyboard, a button by click. */
function activate(host: HTMLElement | undefined) {
  const trigger = host?.querySelector<HTMLElement>('button, [role="button"]');
  if (!trigger) return;
  trigger.focus();
  // A menu trigger opens on Enter (Kobalte menus ignore click); a popover
  // or a plain button opens on click.
  const popup = trigger.getAttribute('aria-haspopup');
  if (popup === 'menu' || popup === 'true') {
    trigger.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    );
    return;
  }
  trigger.click();
}

/**
 * A page's view options as one floating dropdown under the title row's
 * sliders button (Assets' menu): Ask iQ, Filter, the layout, sort and group.
 * It lies over the page and moves nothing. Nothing the title row already
 * shows (More, Share, the side panel) and no New belong in it.
 */
export function PageControlsMenu(props: PageControlsMenuProps) {
  const [open, setOpen] = createSignal(false);
  // With a Filter row here, the side panel's funnel is a second one.
  createEffect(() => {
    if (props.filter) registerMenuFilter();
  });
  const subRows = new Map<string, HTMLElement>();
  const [asking, setAsking] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  // A row that opens something else (the filter menu, a page menu) runs once
  // this menu has handed focus back, so the two never fight over it.
  let after: (() => void) | undefined;
  const runAfterClose = (run: () => void) => () => {
    after = run;
  };
  const inlineChoices = () => (props.choices ?? []).filter((c) => c.inline);
  const subChoices = () => (props.choices ?? []).filter((c) => !c.inline);
  const hasTop = () => Boolean(props.askIq || props.filter);
  const hasLinked = () => (props.linked ?? []).length > 0;

  onMount(() =>
    props.api?.({
      open: () => setOpen(true),
      openChoice: (key) => {
        setOpen(true);
        // Once the menu has taken focus, its row opens the submenu as the
        // keyboard does, so focus lands on the current choice.
        setTimeout(() => {
          const row = subRows.get(key);
          if (!row) return;
          row.focus();
          row.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
          );
        }, 60);
      },
      focusTrigger: () => trigger?.focus(),
    })
  );

  const askIqNow = async (ask: NonNullable<PageControlsMenuProps['askIq']>) => {
    setAsking(true);
    try {
      const query = ask.query?.().trim();
      // Loaded on use: the chat module is large and every list page has this menu.
      const { openChatWithInput } = await import(
        '@app/features/chat/ChatWithAgentButton'
      );
      await openChatWithInput(query ? `${query} ` : '', {
        instructions: ask.instructions,
      });
    } finally {
      setAsking(false);
    }
  };

  let filterHost: HTMLSpanElement | undefined;
  const linkedHosts: HTMLSpanElement[] = [];

  return (
    <span class="relative inline-flex">
      <Dropdown open={open()} onOpenChange={setOpen} placement="bottom-end">
        <Dropdown.Trigger
          as={Button}
          variant="ghost"
          size="icon-sm"
          ref={(element: HTMLButtonElement) => {
            trigger = element;
            props.triggerRef?.(element);
          }}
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
              <Show when={props.askIq}>
                {(ask) => (
                  <Dropdown.Item
                    data-page-controls-ask-iq=""
                    disabled={asking()}
                    onSelect={() =>
                      fireAndForget(askIqNow(ask()), 'page-controls-ask-iq')
                    }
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
                    onSelect={runAfterClose(() => {
                      const opener = filter().onOpen;
                      if (opener) opener();
                      else activate(filterHost);
                    })}
                  >
                    <FilterIcon class="size-4 shrink-0" aria-hidden="true" />
                    <span class="flex-1">{t('viewMenus.filter')}</span>
                    <Show when={filter().activeCount > 0}>
                      <span class="rounded-full bg-accent/15 px-1.5 text-xs tabular-nums text-ink">
                        {filter().activeCount}
                      </span>
                    </Show>
                    <Hotkey token={TOKENS.soup.filter} theme="subtle" />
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

          <Show when={subChoices().length > 0 || hasLinked()}>
            <Show when={hasTop() || inlineChoices().length > 0}>
              <Dropdown.Separator />
            </Show>
            <Dropdown.Group>
              <For each={subChoices()}>
                {(choice) => {
                  const key = () => choice.key ?? choice.label;
                  const icon = () => (choice.icon ?? CHOICE_ICONS[key()])?.();
                  // In a narrow window neither side has room for the
                  // submenu: it may lie over this menu, never off screen.
                  return (
                    <Dropdown.Sub overlap overflowPadding={8}>
                      <Dropdown.SubTrigger
                        data-page-controls-choice={key()}
                        ref={(element: HTMLElement) =>
                          subRows.set(key(), element)
                        }
                      >
                        {icon()}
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
                  );
                }}
              </For>
              <For each={props.linked}>
                {(linked, index) => (
                  <Dropdown.Item
                    data-page-controls-linked={linked.label}
                    onSelect={runAfterClose(() =>
                      activate(linkedHosts[index()])
                    )}
                  >
                    <Show when={linked.icon}>{(icon) => icon()()}</Show>
                    <span class="flex-1">{linked.label}</span>
                    <Show when={(linked.count ?? 0) > 0}>
                      <span class="rounded-full bg-accent/15 px-1.5 text-xs tabular-nums text-ink">
                        {linked.count}
                      </span>
                    </Show>
                    <CaretRightIcon
                      class="size-3.5 shrink-0 text-ink-muted"
                      aria-hidden="true"
                    />
                  </Dropdown.Item>
                )}
              </For>
            </Dropdown.Group>
          </Show>

          <Show when={(props.actions ?? []).length > 0}>
            <Dropdown.Separator />
            <Dropdown.Group>
              <For each={props.actions}>
                {(action) => (
                  <Dropdown.Item onSelect={runAfterClose(action.run)}>
                    <Show when={action.icon}>{(icon) => icon()()}</Show>
                    <span class="flex-1">{action.label}</span>
                  </Dropdown.Item>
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

      {/* The page's own menus, out of sight at the sliders button: a row
          opens one, and it drops from here. */}
      <Show when={props.filter?.control}>
        <ControlHost ref={(element) => (filterHost = element)}>
          {props.filter?.control}
        </ControlHost>
      </Show>
      <For each={props.linked}>
        {(linked, index) => (
          <ControlHost
            ref={(element) => {
              linkedHosts[index()] = element;
            }}
          >
            {linked.control}
          </ControlHost>
        )}
      </For>
    </span>
  );
}

function ControlHost(props: {
  ref: (element: HTMLSpanElement) => void;
  children: JSX.Element;
}) {
  return (
    <span
      ref={(element) => {
        props.ref(element);
        // Out of the tab order: the menu's row is how a person reaches it.
        queueMicrotask(() => {
          for (const control of element.querySelectorAll<HTMLElement>(
            'button, [role="button"]'
          ))
            control.tabIndex = -1;
        });
      }}
      aria-hidden="true"
      data-page-controls-host=""
      class="pointer-events-none absolute top-full right-0 size-px overflow-hidden opacity-0"
    >
      {props.children}
    </span>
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
export function PageControlsAnchor(props: { focusTrigger: () => void }) {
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
