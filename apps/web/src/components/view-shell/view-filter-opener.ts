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
};

export const ViewFilterOpenerContext = createContext<ViewFilterOpener>();

export function createViewFilterOpener(): ViewFilterOpener {
  const [open, setOpen] = createSignal<Open>();
  return {
    open,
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

export function useViewFilterOpener() {
  return useContext(ViewFilterOpenerContext)?.open;
}
