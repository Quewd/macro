import { mergeRefs } from '@solid-primitives/refs';
import {
  createEffect,
  createSignal,
  on,
  type ParentProps,
  Show,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { useListSearchKeys } from './list-search-keys';
import {
  navigationPanel,
  useNavigationPanelHost,
  useNavigationPanelSearch,
} from './navigation-panel';
import { SearchBar } from './SearchBar';

/** A page's list controls in the window's panel, before its search. */
export function NavigationPanelActions(props: ParentProps) {
  const hosted = useNavigationPanelHost();
  return (
    <Show when={hosted() && navigationPanel.actions()}>
      {(mount) => (
        <Portal
          mount={mount()}
          ref={(element) => {
            element.className = 'flex items-center gap-1 empty:hidden';
          }}
        >
          {props.children}
        </Portal>
      )}
    </Show>
  );
}

/**
 * The page's search, opened by the panel's search button, for a page whose
 * list has no search field of its own there. The field sits above what the
 * page lists and stays while it holds a query.
 */
export function NavigationPanelSearch(props: {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Moves keyboard focus into the results. */
  focusResults?: () => void;
  hasResults?: () => boolean;
  ref?: (element: HTMLInputElement) => void;
}) {
  const hosted = useNavigationPanelHost();
  const [open, setOpen] = createSignal(false);
  let input: HTMLInputElement | undefined;
  const shown = () => open() || props.value !== '';
  const close = () => {
    props.onValueChange('');
    setOpen(false);
  };

  useNavigationPanelSearch({
    label: () => props.label,
    open: () => {
      if (shown() && props.value === '') {
        close();
        return;
      }
      setOpen(true);
      queueMicrotask(() => input?.focus());
    },
  });
  // Cleared from elsewhere (the page's own field, or Escape in the list), the
  // field goes; emptied by hand, it stays for the next query.
  createEffect(
    on(
      () => props.value,
      (value) => {
        if (value === '' && document.activeElement !== input) setOpen(false);
      },
      { defer: true }
    )
  );
  const keys = useListSearchKeys({
    value: () => props.value,
    clear: close,
    focusResults: () => props.focusResults,
    hasResults: props.hasResults,
    input: () => input,
    trigger: () => undefined,
  });

  return (
    <Show when={hosted() && shown() && navigationPanel.searchSlot()}>
      {(mount) => (
        <Portal mount={mount()}>
          <div
            class="px-(--sidebar-gutter) pb-2"
            style={{ '--view-search-height': 'var(--sidebar-row-height)' }}
            data-sidebar-search=""
          >
            <SearchBar
              ref={mergeRefs((element) => (input = element), props.ref)}
              label={props.label}
              placeholder={props.label}
              value={props.value}
              onValueChange={(value) => {
                setOpen(true);
                props.onValueChange(value);
              }}
              autocomplete="off"
              onKeyDown={keys.onKeyDown}
              onEscape={() => {
                keys.onEscape();
                // Escape can empty a search field by itself.
                setTimeout(() => {
                  if (props.value === '') setOpen(false);
                });
              }}
              onClose={close}
            />
          </div>
        </Portal>
      )}
    </Show>
  );
}
