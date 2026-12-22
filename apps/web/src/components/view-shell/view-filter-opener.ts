import {
  type Accessor,
  createContext,
  createSignal,
  onCleanup,
  useContext,
} from 'solid-js';

type Open = () => void;

/** The page's filter menu, opened by the navigation header's Filter button. */
export type ViewFilterOpener = {
  open: Accessor<Open | undefined>;
  register: (open: Open) => void;
  /** The page's View options menu has a Filter row of its own. */
  menuHasFilter: Accessor<boolean>;
  registerMenuFilter: () => void;
};

export const ViewFilterOpenerContext = createContext<ViewFilterOpener>();

export function createViewFilterOpener(): ViewFilterOpener {
  const [open, setOpen] = createSignal<Open>();
  const [menuFilters, setMenuFilters] = createSignal(0);
  return {
    open,
    menuHasFilter: () => menuFilters() > 0,
    registerMenuFilter() {
      setMenuFilters((count) => count + 1);
      onCleanup(() => setMenuFilters((count) => count - 1));
    },
    register(next) {
      setOpen(() => next);
      // The latest filter menu wins; a menu leaving only clears itself.
      onCleanup(() =>
        setOpen((current) => (current === next ? undefined : current))
      );
    },
  };
}

/** Lets this view's navigation header open `open`; a no-op outside a view. */
export function registerViewFilter(open: Open) {
  useContext(ViewFilterOpenerContext)?.register(open);
}

/**
 * Marks that this view's View options menu has its own Filter row. One filter
 * control per page (Eric, 2026-12-21): the side panel's funnel then steps
 * aside. Call while the row is offered; it clears itself on cleanup.
 */
export function registerMenuFilter() {
  useContext(ViewFilterOpenerContext)?.registerMenuFilter();
}

/** Whether this view's View options menu already offers Filter. */
export function useMenuHasFilter(): Accessor<boolean> {
  const context = useContext(ViewFilterOpenerContext);
  return () => context?.menuHasFilter() ?? false;
}

export function useViewFilterOpener() {
  return useContext(ViewFilterOpenerContext)?.open;
}
