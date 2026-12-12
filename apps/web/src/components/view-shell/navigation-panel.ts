import { makePersistedState } from '@app/lib/persistence';
import { SplitPanelContext } from '@components/app/split-layout/context';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import {
  type Accessor,
  createRoot,
  createSignal,
  onCleanup,
  onMount,
  useContext,
} from 'solid-js';
import { z } from 'zod';
import { DEFAULT_ASIDE_LAYOUT } from './view-shell-layout';

const OPEN_KEY = 'quewd:navigation-panel:open';
const OPEN_VALUE = z.enum(['true', 'false']);

/** What a page does when its own row in the panel is pressed. */
export type NavigationRowAction = {
  open: () => void;
  /** Whether the row is lit; the panel decides when this is left out. */
  isActive?: Accessor<boolean>;
};

/**
 * The desktop window's one navigation panel. Its header, destinations, and
 * footer stay put on every page; the first split's page shows its own
 * navigation in the space between them. The window chrome, shortcuts, and
 * pages share this one state, so only the person opens or closes it.
 */
const state = createRoot(() => {
  const [open, setOpen] = makePersistedState(createSignal(true), {
    storages: {
      restore: () => {
        const parsed = OPEN_VALUE.safeParse(localStorage.getItem(OPEN_KEY));
        return parsed.success ? parsed.data === 'true' : undefined;
      },
      write: (value) => localStorage.setItem(OPEN_KEY, String(value)),
    },
  });
  const [width, setWidth] = createSignal(DEFAULT_ASIDE_LAYOUT.width);
  const [element, setElement] = createSignal<HTMLElement>();
  const [slot, setSlot] = createSignal<HTMLElement>();
  const [actions, setActions] = createSignal<HTMLElement>();
  const [pageCount, setPageCount] = createSignal(0);
  const [rows, setRows] = createSignal<
    ReadonlyMap<string, NavigationRowAction>
  >(new Map());
  return {
    open,
    setOpen,
    width,
    setWidth,
    element,
    setElement,
    slot,
    setSlot,
    actions,
    setActions,
    pageCount,
    setPageCount,
    rows,
    setRows,
  };
});

/** The row pressed on another page, run once its own page is there. */
let pendingRow: string | undefined;

function setOpen(open: boolean) {
  // A dragged width lasts while the panel stays open.
  if (!open) state.setWidth(DEFAULT_ASIDE_LAYOUT.width);
  state.setOpen(open);
}

export const navigationPanel = {
  isMounted: () => state.element() !== undefined,
  isOpen: state.open,
  setOpen,
  toggle: () => setOpen(!state.open()),
  width: state.width,
  resize: (width: number) =>
    state.setWidth(
      Math.min(
        DEFAULT_ASIDE_LAYOUT.max,
        Math.max(DEFAULT_ASIDE_LAYOUT.min, width)
      )
    ),
  element: state.element,
  setElement: state.setElement,
  /** Where a page's navigation goes. */
  slot: state.slot,
  setSlot: state.setSlot,
  /** Where a page's list controls go, beside the panel's search. */
  actions: state.actions,
  setActions: state.setActions,
  /** Whether the first split's page brings its own navigation. */
  hasPage: () => state.pageCount() > 0,
  /** Counts a page's navigation in; returns its removal. */
  addPage: () => {
    state.setPageCount((count) => count + 1);
    return () => {
      state.setPageCount((count) => count - 1);
    };
  },
  row: (id: string) => state.rows().get(id),
  /** Runs a row's action now, or once the page `navigate` opens is there. */
  openRow: (id: string, navigate: () => void) => {
    const row = state.rows().get(id);
    if (row) {
      row.open();
      return;
    }
    pendingRow = id;
    navigate();
  },
  clearPendingRow: () => {
    pendingRow = undefined;
  },
};

/**
 * Whether this page's navigation shows in the window's panel: the first split
 * on desktop. A preview inside a page, and any other split, keep their own.
 */
export function useNavigationPanelHost(): Accessor<boolean> {
  const split = useContext(SplitPanelContext);
  if (!split || split.isInlinePreview || isTouchDevice()) return () => false;
  return () =>
    navigationPanel.isMounted() &&
    split.handle.isFirst() &&
    !split.handle.isPopover?.();
}

/** Gives a destination's row in the panel its page's own action. */
export function useNavigationRow(id: string, action: NavigationRowAction) {
  const hosted = useNavigationPanelHost();
  onMount(() => {
    if (!hosted()) return;
    state.setRows((rows) => new Map(rows).set(id, action));
    if (pendingRow !== id) return;
    pendingRow = undefined;
    action.open();
  });
  onCleanup(() =>
    state.setRows((rows) => {
      if (rows.get(id) !== action) return rows;
      const next = new Map(rows);
      next.delete(id);
      return next;
    })
  );
}
