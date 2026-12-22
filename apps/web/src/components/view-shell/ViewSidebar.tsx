import { t } from '@app/lib/i18n';
import { SplitHeaderContextMenu } from '@components/app/split-layout/components/SplitHeaderContextMenu';
import { SplitPanelContext } from '@components/app/split-layout/context';
import { registerHotkey } from '@core/hotkey/hotkeys';
import { TOKENS } from '@core/hotkey/tokens';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { callHandler } from '@kobalte/utils';
import { mergeRefs } from '@solid-primitives/refs';
import { useDragDropContext } from '@thisbeyond/solid-dnd';
import { Button, type ButtonProps, cn } from '@ui';
import { CollapseTransition } from '@ui/components/CollapseTransition';
import type { JSX } from 'solid-js';
import {
  createContext,
  createSignal,
  Show,
  splitProps,
  useContext,
} from 'solid-js';
import { Dynamic } from 'solid-js/web';
import {
  QuewdFilterIcon,
  QuewdSearchIcon,
} from '../app/sidebar-next/quewd-icons';
import { useChosenDestination } from './chosen-destination';
import { useListSearchKeys } from './list-search-keys';
import { NavigationPanelActions } from './NavigationPanelSlots';
import { useNavigationPanelSearch } from './navigation-panel';
import { SearchBar } from './SearchBar';
import { SidebarSection } from './SidebarSection';
import { SidebarSectionHeader } from './SidebarSectionHeader';
import { SidebarSections } from './SidebarSections';
import {
  ViewSidebarCloseButton,
  ViewSidebarToggle,
} from './ViewNavigationControls';
import { useMenuHasFilter, useViewFilterOpener } from './view-filter-opener';
import { useInNavigationPanel, ViewShellContext } from './view-shell-context';

const SidebarViewContext = createContext<{ view: () => string | undefined }>();

function Root(props: JSX.HTMLAttributes<HTMLElement> & { reorderId?: string }) {
  const [local, rest] = splitProps(props, ['children', 'class', 'reorderId']);
  // A destination chosen here before the tabs of the view it opens mount
  // still leaves the keyboard on that view.
  useChosenDestination();
  return (
    <SidebarViewContext.Provider value={{ view: () => local.reorderId }}>
      <aside
        {...rest}
        class={cn(
          'flex size-full min-h-0 min-w-0 flex-col bg-panel not-touch:bg-page',
          local.class
        )}
        data-view-sidebar=""
      >
        {local.children}
      </aside>
    </SidebarViewContext.Provider>
  );
}

type SearchControls = {
  /** Collapses the header's search field. */
  close: () => void;
  /** The header button that opens the field. */
  button: () => HTMLElement | undefined;
};

const SearchControlsContext = createContext<SearchControls>();

/** Quewd's search palette, loaded on demand: the command feature imports this shell. */
async function openSearchPalette() {
  const { CommandState } = await import('@app/features/command');
  CommandState.open();
}

function Header(
  props: JSX.HTMLAttributes<HTMLDivElement> & {
    search?: () => JSX.Element;
    searchLabel?: string;
    searchOpen?: boolean;
    onSearchOpenChange?: (open: boolean) => void;
    /** View controls (e.g. filters) in the right group, before search. */
    actions?: JSX.Element;
    collapseControl?: JSX.Element;
  }
) {
  const [local, rest] = splitProps(props, [
    'children',
    'class',
    'actions',
    'search',
    'searchLabel',
    'searchOpen',
    'onSearchOpenChange',
    'collapseControl',
  ]);
  const ws = useContext(ViewShellContext);
  const inPanel = useInNavigationPanel();
  // A sidebar docked beside touch content is that view's list, as on a phone,
  // which has no header; sheets and overlays keep theirs.
  const dockedOnTouch = () =>
    isTouchDevice() && !!ws && !ws.aside.isSheet() && !ws.aside.isOverlay();
  const [open, setOpen] = createSignal(false);
  const searchOpen = () => local.searchOpen ?? open();
  const pageFilter = useViewFilterOpener();
  const menuHasFilter = useMenuHasFilter();
  let searchArea: HTMLDivElement | undefined;
  let searchButton: HTMLButtonElement | undefined;
  const closeSearch = () => {
    setOpen(false);
    local.onSearchOpenChange?.(false);
  };
  const focusSearchField = () =>
    queueMicrotask(() =>
      searchArea
        ?.querySelector<HTMLElement>('input, [contenteditable="true"]')
        ?.focus()
    );
  const openSearch = () => {
    if (!searchOpen()) {
      setOpen(true);
      local.onSearchOpenChange?.(true);
    }
    focusSearchField();
  };
  // The header's magnifier searches everything (the palette, as ChatGPT's
  // sidebar does); '/' filters this list in place.
  const split = useContext(SplitPanelContext);
  if (split) {
    registerHotkey({
      hotkey: '/',
      scopeId: split.splitHotkeyScope,
      description: local.searchLabel ?? 'Search',
      condition: () => !isTouchDevice() && Boolean(local.search),
      keyDownHandler: () => {
        openSearch();
        return true;
      },
    });
  }
  // Without its own controls, the header offers the page's filter and the
  // search palette, on this page.
  const ListControls = () => (
    <>
      {local.actions}
      <Show
        when={
          !isTouchDevice() &&
          !('actions' in props) &&
          !menuHasFilter() &&
          pageFilter?.()
        }
      >
        {(open) => (
          <Control
            aria-label={t('viewMenus.filterList')}
            data-view-sidebar-filter=""
            onClick={() => open()()}
          >
            <QuewdFilterIcon class="size-4" />
          </Control>
        )}
      </Show>
    </>
  );
  // The window's panel has the title and search: only the list's controls
  // join them there.
  const PanelActions = () => (
    <NavigationPanelActions>
      <ListControls />
    </NavigationPanelActions>
  );
  // The panel's search button opens this list's own field, and closes it
  // again while it is empty.
  useNavigationPanelSearch(
    {
      label: () => local.searchLabel ?? t('nav.search'),
      open: () => {
        const field = searchArea?.querySelector('input');
        if (searchOpen() && field?.value === '') closeSearch();
        else openSearch();
      },
    },
    () => inPanel() && Boolean(local.search)
  );
  return (
    <Show
      when={!dockedOnTouch()}
      fallback={<div aria-hidden="true" class="h-(--safe-top) shrink-0" />}
    >
      <Show when={!inPanel()} fallback={<PanelActions />}>
        <SplitHeaderContextMenu>
          <div
            {...rest}
            class={cn(
              'flex h-12 min-w-0 shrink-0 items-center justify-between gap-3 py-3 pl-(--sidebar-content-inset) pr-(--sidebar-header-action-inset) touch:h-[calc(var(--safe-top,0px)+3rem)] touch:pb-0 touch:pt-(--safe-top) [&_[data-split-panel-close]]:ml-(--sidebar-control-overhang)',
              local.class
            )}
            data-view-sidebar-header=""
          >
            <div class="min-w-0 flex-1">{local.children}</div>
            <div class="ml-auto flex shrink-0 items-center gap-1">
              <ListControls />
              <Show when={!isTouchDevice()}>
                <Control
                  ref={searchButton}
                  aria-label={t('nav.search')}
                  tooltip={{
                    content: t('nav.search'),
                    hotkey: TOKENS.global.commandMenu,
                  }}
                  data-view-sidebar-search=""
                  onClick={() =>
                    fireAndForget(openSearchPalette(), 'view-sidebar-search')
                  }
                >
                  <QuewdSearchIcon class="size-4" />
                </Control>
              </Show>
              {local.collapseControl ?? <ViewSidebarToggle action="collapse" />}
            </div>
          </div>
        </SplitHeaderContextMenu>
      </Show>
      <Show when={!isTouchDevice() && searchOpen()}>
        <div
          ref={searchArea}
          class="min-w-0 px-(--sidebar-gutter) pt-(--sidebar-gutter)"
          style={{ '--view-search-height': 'var(--sidebar-row-height)' }}
          data-sidebar-search=""
        >
          <SearchControlsContext.Provider
            value={{ close: closeSearch, button: () => searchButton }}
          >
            {local.search?.()}
          </SearchControlsContext.Provider>
        </div>
      </Show>
    </Show>
  );
}

/**
 * The search field of a sidebar that is the list it searches (Home, Chat,
 * Agents), in its header's search slot. It keeps the list search keys of
 * `ListHeaderSearch`: ArrowDown or Enter moves to the first result, and
 * Escape leaves the field with the search, which Escape in the list keeps. An
 * empty field collapses back to the header's search button.
 */
function Search(props: {
  label: string;
  placeholder?: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Moves keyboard focus into the sidebar's result list. */
  focusResults?: () => void;
  /** Whether that list has a row; see `ListSearchKeysOptions.hasResults`. */
  hasResults?: () => boolean;
  hotkey?: string;
  ref?: (element: HTMLInputElement) => void;
}) {
  const header = useContext(SearchControlsContext);
  let input: HTMLInputElement | undefined;
  const keys = useListSearchKeys({
    value: () => props.value,
    clear: () => {
      props.onValueChange('');
      header?.close();
    },
    focusResults: () => props.focusResults,
    hasResults: props.hasResults,
    input: () => input,
    trigger: () => header?.button(),
  });

  return (
    <SearchBar
      ref={mergeRefs((element) => (input = element), props.ref)}
      label={props.label}
      placeholder={props.placeholder ?? props.label}
      value={props.value}
      onValueChange={props.onValueChange}
      hotkey={props.hotkey}
      // The browser's own history popup would take ArrowDown and Enter.
      autocomplete="off"
      onKeyDown={keys.onKeyDown}
      onEscape={keys.onEscape}
    />
  );
}

function Title(
  props: JSX.HTMLAttributes<HTMLHeadingElement> & {
    /** A navigation title; false sizes the name for a collapsed header. */
    caret?: boolean;
  }
) {
  const [local, rest] = splitProps(props, ['caret', 'children', 'class']);
  return (
    <h1
      {...rest}
      class={cn(
        'flex min-w-0 max-w-full flex-1 items-center font-semibold text-ink',
        // A navigation title ("Chat ▾") is set as large as ChatGPT's
        // "Codex ▾"; a collapsed header's name stays row-sized.
        (local.caret ?? true) ? 'sidebar-title' : 'text-sm tracking-[-0.03em]',
        local.class
      )}
    >
      <span class="truncate">{local.children}</span>
    </h1>
  );
}

/** The shared inset between the title bar and a create action or toolbar. */
function Primary(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  return (
    <div
      {...rest}
      class={cn(
        'min-w-0 px-(--sidebar-gutter) pt-(--sidebar-gutter) empty:hidden',
        local.class
      )}
    >
      {local.children}
    </div>
  );
}

/** A row of controls whose last button sits on the right icon rail. */
function Toolbar(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  return (
    <div
      {...rest}
      class={cn(
        'flex h-(--sidebar-row-height) min-w-0 items-center justify-between gap-2 pl-(--sidebar-item-inset) pr-(--sidebar-action-inset)',
        local.class
      )}
    >
      {local.children}
    </div>
  );
}

function Control(props: ButtonProps) {
  const [local, rest] = splitProps(props, ['class']);
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      {...rest}
      class={cn('shrink-0', local.class)}
      data-view-sidebar-control=""
    />
  );
}

function Content(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['children', 'class', 'ref']);
  const view = useContext(SidebarViewContext);
  const dnd = useDragDropContext();
  let viewport: HTMLDivElement | undefined;
  return (
    <div
      ref={mergeRefs(local.ref, (element) => {
        viewport = element;
      })}
      {...rest}
      class={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col gap-(--sidebar-section-gap) overflow-auto px-(--sidebar-gutter) py-(--sidebar-content-inset)',
        local.class
      )}
      data-view-sidebar-content=""
    >
      <Show when={dnd && view?.view()} fallback={local.children}>
        {(id) => (
          <SidebarSections view={id()} viewport={() => viewport}>
            {local.children}
          </SidebarSections>
        )}
      </Show>
    </div>
  );
}

function Nav(props: JSX.HTMLAttributes<HTMLElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  return (
    <nav
      {...rest}
      class={cn(
        'flex min-w-0 shrink-0 flex-col gap-(--sidebar-row-gap)',
        local.class
      )}
    >
      {local.children}
    </nav>
  );
}

function Item(
  props: JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
    active?: boolean;
    /** Shows the unread dot at the row's trailing edge, beside its time. */
    unread?: boolean;
    /** Shows a red dot in the same slot (the last turn failed); wins over unread. */
    failed?: boolean;
    as?: 'div';
  }
) {
  const [local, rest] = splitProps(props, [
    'as',
    'active',
    'unread',
    'failed',
    'children',
    'aria-current',
    'class',
    'type',
    'onClick',
  ]);
  const shell = useContext(ViewShellContext);
  const ariaCurrent = () => {
    if (local['aria-current'] !== undefined) return local['aria-current'];
    if (local.active) return 'page';
    return undefined;
  };
  return (
    <Dynamic
      component={local.as ?? 'button'}
      {...rest}
      type={local.type ?? 'button'}
      aria-current={ariaCurrent()}
      data-view-sidebar-item=""
      // The current page's row keeps its selected fill when pressed.
      data-press-surface={local.active ? 'self' : ''}
      onClick={(
        event: MouseEvent & {
          currentTarget: HTMLButtonElement;
          target: Element;
        }
      ) => {
        callHandler(event, local.onClick);
        if (!event.defaultPrevented && shell?.aside.isSheet())
          shell.aside.collapse();
      }}
      class={cn(
        'relative flex h-(--sidebar-row-height) w-full min-w-0 shrink-0 items-center justify-start gap-(--sidebar-label-gap) rounded-[var(--radius-control,10px)] border-0 px-(--sidebar-item-inset) py-0 text-left text-sm leading-5 font-normal transition-none touch:h-11',
        // outline-none leaves the outline style at none; focus restores it.
        'outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent disabled:opacity-50',
        // Rows read light grey. Hover raises the row onto the composer's
        // plate with its text unchanged; the current page's row keeps that
        // plate and turns white. Same on every device.
        local.active
          ? 'row-plate text-ink'
          : 'text-ink-muted not-disabled:hover:row-plate',
        local.class
      )}
    >
      {local.children}
      {/* The unread (or failed) dot sits at the row's top-right, beside its
          time, as in Codex; rows keep one left edge with or without it. */}
      <Show when={local.unread || local.failed}>
        <span
          data-view-sidebar-dot=""
          class="pointer-events-none flex h-5 w-1.5 shrink-0 items-center justify-center"
        >
          <RowDot failed={local.failed} />
        </span>
      </Show>
    </Dynamic>
  );
}

/**
 * A row's leading icon. Side-panel rows show none (the row's leading slot
 * holds only its unread dot), so this renders nothing; callers keep passing
 * glyphs so a row can opt back in without new plumbing.
 */
function Icon(_props: JSX.HTMLAttributes<HTMLSpanElement>) {
  return null;
}

/** The one row dot: unread (blue) or failed (red), one size. */
function RowDot(props: { failed?: boolean; class?: string }) {
  return (
    <span
      role="img"
      aria-label={
        props.failed ? t('agentWork.rowFailed') : t('viewMenus.unread')
      }
      data-view-sidebar-unread=""
      data-failed={props.failed ? '' : undefined}
      class={cn(
        'size-1.5 shrink-0 rounded-full',
        props.failed ? 'bg-failure' : 'bg-accent',
        props.class
      )}
    />
  );
}

/**
 * The row dot for rows that are not a ViewSidebar.Item. It sits where an
 * Item puts it: at the row's trailing inset, centered on the first line. The
 * row must be `relative`; its content starts at `--sidebar-dot-content-x`,
 * the same left edge as every Item.
 */
function UnreadDot(props: { failed?: boolean; class?: string }) {
  return (
    <RowDot
      failed={props.failed}
      class={cn(
        'pointer-events-none absolute right-(--sidebar-item-inset) top-[calc(var(--sidebar-row-height)/2)] -translate-y-1/2',
        props.class
      )}
    />
  );
}

/** Non-interactive trailing glyphs use the same rail as trailing buttons. */
function Trailing(props: JSX.HTMLAttributes<HTMLSpanElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  return (
    <span
      {...rest}
      aria-hidden="true"
      class={cn(
        'ml-auto flex size-(--sidebar-icon-slot) shrink-0 items-center justify-center',
        local.class
      )}
      data-view-sidebar-trailing=""
    >
      {local.children}
    </span>
  );
}

/** A tree destination with a separate disclosure action in the trailing lane. */
function TreeItem(props: {
  active?: boolean;
  expanded?: boolean;
  label: string;
  onToggle: () => void;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <div class="relative min-w-0">
      <Item
        active={props.active}
        title={props.label}
        onClick={props.onClick}
        class="pr-9 touch:pr-12"
      >
        {props.children}
      </Item>
      <Show when={props.expanded !== undefined}>
        <span class="absolute right-(--sidebar-action-inset) top-1/2 flex -translate-y-1/2">
          <Control
            class="rounded-md after:absolute after:-inset-1"
            aria-label={`${props.expanded ? 'Collapse' : 'Expand'} ${props.label}`}
            aria-expanded={props.expanded}
            onClick={props.onToggle}
          >
            <CaretDownIcon
              class={cn(
                'size-3 touch:size-4 transition-transform -rotate-90',
                props.expanded && 'rotate-0'
              )}
            />
          </Control>
        </span>
      </Show>
    </div>
  );
}

/** Indent children one icon slot, with the rail centered under the parent icon. */
function Branch(
  props: JSX.HTMLAttributes<HTMLDivElement> & { open?: boolean }
) {
  const [local, rest] = splitProps(props, ['children', 'class', 'open']);
  return (
    <CollapseTransition open={local.open ?? true}>
      <div
        {...rest}
        class={cn(
          'relative min-w-0 pl-(--sidebar-icon-slot) before:pointer-events-none before:absolute before:inset-y-0 before:left-(--sidebar-local-rail) before:w-px before:-translate-x-1/2 before:bg-edge-divider',
          local.class
        )}
        data-view-sidebar-branch=""
      >
        {local.children}
      </div>
    </CollapseTransition>
  );
}

/** Shared create surface, also usable as a menu trigger. */
function Action(props: JSX.ButtonHTMLAttributes<HTMLButtonElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  return (
    <Button
      variant="secondary"
      type="button"
      {...rest}
      class={cn(
        'h-(--sidebar-row-height) w-full min-w-0 justify-start gap-(--sidebar-label-gap) px-(--sidebar-item-inset) text-left touch:h-11',
        local.class
      )}
    >
      {local.children}
    </Button>
  );
}

function Footer(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  return (
    <div
      {...rest}
      class={cn(
        'shrink-0 border-t border-edge-frame px-(--sidebar-gutter) py-3',
        local.class
      )}
    >
      {local.children}
    </div>
  );
}

export const ViewSidebar = Object.assign(Root, {
  Root,
  Header,
  Toggle: ViewSidebarToggle,
  Search,
  CloseButton: ViewSidebarCloseButton,
  Title,
  Primary,
  Toolbar,
  Control,
  Content,
  Nav,
  Section: SidebarSection,
  SectionHeader: SidebarSectionHeader,
  Item,
  Icon,
  UnreadDot,
  Trailing,
  TreeItem,
  Branch,
  Action,
  Footer,
});
