import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { Button, cn } from '@ui';
import { SearchIcon } from '@ui/icons';
import {
  children,
  createEffect,
  createSignal,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import {
  type ListSearchSuggestions,
  useListSearchKeys,
} from './list-search-keys';
import { SearchBar } from './SearchBar';
import type { SearchTextPart } from './search-operator-text';
import {
  TitleRowExtrasScope,
  TitleRowExtrasSlot,
  TitleRowMenuSlot,
} from './title-row-actions';
import { ViewShell } from './ViewShell';

type ListHeaderProps = {
  title: JSX.Element;
  /** Islands and controls after the title; omit for a title-only header. */
  children?: JSX.Element;
  /** The row the actions sit in, for a view that makes room when they overflow it. */
  actionsRef?: (element: HTMLDivElement) => void;
  /** One of the controls is open, so the panel that holds them opens. */
  controlsOpen?: boolean;
  /**
   * The page's controls as one dropdown menu (a `Dropdown` with its trigger),
   * in the title row's controls button's place.
   */
  menu?: JSX.Element;
};

export function ListHeader(props: ListHeaderProps) {
  const menu = children(() => props.menu);
  // Without a menu the actions go to the title row's controls, where a New
  // gives way to the side panel's: they are created inside that scope.
  return (
    <TitleRowExtrasScope active={() => menu.toArray().length === 0}>
      <ListHeaderRow {...props} menu={menu()} />
    </TitleRowExtrasScope>
  );
}

function ListHeaderRow(props: ListHeaderProps) {
  const actions = children(() => props.children);
  const menu = children(() => props.menu);
  return (
    <ViewShell.TopBar class="gap-2 pr-4">
      {/* Reserve title width before actions; padding keeps focus rings unclipped. */}
      <div class="-m-1 min-w-0 flex-initial truncate p-1">{props.title}</div>
      {/* With a menu, what the page still keeps in the row (an open search
          field, a saved view's Save) sits in the row itself: the view
          options live in the menu, which floats and moves nothing. */}
      <Show when={menu.toArray().length > 0 && actions.toArray().length > 0}>
        <div
          ref={props.actionsRef}
          data-list-header-inline=""
          class="-m-1 ml-auto flex min-w-0 flex-1 items-center justify-end-safe gap-2 p-1 empty:hidden"
        >
          {actions()}
        </div>
      </Show>
      <Show when={menu.toArray().length === 0 && actions.toArray().length > 0}>
        <TitleRowExtrasSlot open={props.controlsOpen}>
          <div
            ref={props.actionsRef}
            class="-m-1 flex min-w-0 max-w-full flex-1 items-center justify-end-safe gap-2 overflow-x-auto p-1 [scrollbar-width:none] in-data-title-row-extras-panel:flex-none"
          >
            {actions()}
          </div>
        </TitleRowExtrasSlot>
      </Show>
      <Show when={menu.toArray().length > 0}>
        <TitleRowMenuSlot>{menu()}</TitleRowMenuSlot>
      </Show>
    </ViewShell.TopBar>
  );
}

/**
 * The query belongs to the view. Whether the field is open is local, unless
 * the view keeps it (`open`) to count an open, empty field as a search.
 *
 * The field hands the keyboard to the results instead of trapping it:
 * ArrowDown or Enter moves to the first result, and Escape leaves the field
 * with the query and its results intact. Escape never clears a typed search;
 * the field's clear button does.
 */
export function ListHeaderSearch(props: {
  label: string;
  placeholder?: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Moves keyboard focus into the view's result list. */
  focusResults?: () => void;
  registerFocus: (focus: () => void) => void;
  /**
   * The open field takes the rest of the header, and closes again when it is
   * left empty: once focus leaves the header, so a control beside the title
   * (Email's search tips) can take focus. The view hides its other header
   * actions while it is open.
   */
  wide?: boolean;
  /**
   * Set by a view that keeps the field's open state, to close it itself. An
   * open field is then a search.
   */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onFocusChange?: (focused: boolean) => void;
  suggestions?: ListSearchSuggestions;
  /** Marks operators (`in:sent`) in the text, drawn as tokens. */
  operators?: (value: string) => readonly SearchTextPart[];
  ref?: (element: HTMLDivElement) => void;
  /**
   * The closed field draws no button: the page's controls menu (or a
   * shortcut) opens it, so the title row keeps only its icons.
   */
  hideTrigger?: boolean;
}) {
  const [expandedState, setExpandedState] = createSignal(Boolean(props.value));
  const expanded = () => props.open ?? expandedState();
  const setExpanded = (open: boolean) => {
    if (open === expanded()) return;

    setExpandedState(open);
    props.onOpenChange?.(open);
  };
  let input: HTMLInputElement | undefined;
  let trigger: HTMLButtonElement | undefined;
  // Set while an empty wide field waits for focus to leave its header.
  let stopWatchingHeader: (() => void) | undefined;
  onCleanup(() => stopWatchingHeader?.());
  const focus = () => {
    setExpanded(true);
    queueMicrotask(() => {
      input?.focus();
      input?.select();
    });
  };
  const clear = () => {
    props.onValueChange('');
    setExpanded(false);
  };
  const close = () => {
    clear();
    trigger?.focus();
  };
  const keys = useListSearchKeys({
    value: () => props.value,
    clear,
    focusResults: () => props.focusResults,
    input: () => input,
    trigger: () => trigger,
    suggestions: () => props.suggestions,
  });
  onMount(() => {
    props.registerFocus(focus);
    // A view restored with a search starts with its field open.
    if (expandedState()) props.onOpenChange?.(true);
  });
  // The view keeps its own copy of these; a field that unmounts while open
  // (a tab that cannot search, a thread over the list) must not leave it set.
  // Told after the teardown that unmounts the field: written during it, the
  // view's state makes memos stale while their owner is still being cleaned,
  // and a cleanup that reads one disposes that owner twice and fails the
  // navigation that unmounted the field.
  onCleanup(() => {
    const { onOpenChange, onFocusChange } = props;
    queueMicrotask(() => {
      onOpenChange?.(false);
      onFocusChange?.(false);
    });
  });
  // A field its view closes can go with focus still in it, without a blur.
  createEffect(
    on(
      expanded,
      (open) => {
        if (!open) props.onFocusChange?.(false);
      },
      { defer: true }
    )
  );
  // A query the view sets from outside the field opens it, as a view restored
  // with a search starts with its field open, so a search is never on with
  // its query out of sight.
  createEffect(
    on(
      () => props.value,
      (value) => {
        if (value.trim()) setExpanded(true);
      },
      { defer: true }
    )
  );
  // A wide field hides the header's other actions, so it closes as soon as
  // the view clears its search from outside (a tab change) and nobody is
  // typing in it.
  createEffect(
    on(
      () => props.value,
      (value) => {
        if (!props.wide || value.trim()) return;
        if (document.activeElement !== input) setExpanded(false);
      },
      { defer: true }
    )
  );

  return (
    <div
      ref={props.ref}
      class={cn(
        !expanded() && !props.hideTrigger && 'w-8 shrink-0 touch:w-10',
        !expanded() && props.hideTrigger && 'hidden',
        expanded() && !props.wide && 'w-56 max-w-[40cqw] min-w-24',
        expanded() && props.wide && 'min-w-24 flex-1'
      )}
    >
      <Show
        when={expanded()}
        fallback={
          <Button
            aria-label={props.label}
            tooltip={props.label}
            ref={trigger}
            variant={isTouchDevice() ? 'ghost' : 'secondary'}
            size="icon-md"
            finish={isTouchDevice() ? 'island' : undefined}
            aria-expanded="false"
            onClick={focus}
          >
            <SearchIcon class="size-4 touch:size-6" />
          </Button>
        }
      >
        <SearchBar
          ref={input}
          size="sm"
          class="touch:island touch:h-10"
          label={props.label}
          placeholder={props.placeholder ?? props.label}
          value={props.value}
          onValueChange={props.onValueChange}
          // The browser's own history popup would take ArrowDown and Enter.
          autocomplete="off"
          aria-controls={props.suggestions?.listId}
          aria-activedescendant={props.suggestions?.activeId?.()}
          operators={props.operators}
          onClose={close}
          onKeyDown={keys.onKeyDown}
          onFocus={() => props.onFocusChange?.(true)}
          onBlur={(event) => {
            props.onFocusChange?.(false);
            if (!props.wide || props.value.trim()) return;
            // Focus moving to another control in the header (Email's search
            // tips) keeps the empty field open until it leaves the header.
            const header = input?.closest<HTMLElement>(
              '[data-view-shell-top-bar]'
            );
            const next = event.relatedTarget;
            if (!(header && next instanceof Node && header.contains(next))) {
              setExpanded(false);
              return;
            }
            stopWatchingHeader?.();
            const closeOnLeave = (leave: FocusEvent) => {
              const target = leave.relatedTarget;
              if (
                target !== input &&
                target instanceof Node &&
                header.contains(target)
              )
                return;
              stopWatchingHeader?.();
              if (target !== input && !props.value.trim()) setExpanded(false);
            };
            header.addEventListener('focusout', closeOnLeave);
            stopWatchingHeader = () => {
              header.removeEventListener('focusout', closeOnLeave);
              stopWatchingHeader = undefined;
            };
          }}
          onEscape={keys.onEscape}
        />
      </Show>
    </div>
  );
}
