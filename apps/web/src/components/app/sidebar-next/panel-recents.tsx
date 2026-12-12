import {
  navigationPanel,
  useNavigationPanelHost,
} from '@app/components/view-shell/navigation-panel';
import { DebugSuspense } from '@channel/DebugSuspense';
import { SplitPanelContext } from '@components/app/split-layout/context';
import { lazyNamed } from '@core/util/lazyNamed';
import {
  createEffect,
  createSignal,
  on,
  onCleanup,
  Show,
  useContext,
} from 'solid-js';
import { Portal } from 'solid-js/web';

const HomePanelList = lazyNamed(
  () => import('@app/features/home/components/HomePanelList'),
  'HomePanelList'
);

/** Pages that never bring navigation of their own. */
const PAGES_WITHOUT_NAVIGATION: ReadonlySet<string> = new Set([
  'tasks',
  'explore',
]);

/** How long a page has to bring its own navigation before Recents shows. */
const PAGE_NAVIGATION_GRACE_MS = 250;

/**
 * Pinned and Recents in the side panel while the first split's page brings no
 * navigation of its own. Mounted in every split; only the first one shows it.
 */
export function PanelRecents() {
  const hosted = useNavigationPanelHost();
  const split = useContext(SplitPanelContext);
  const missing = () => hosted() && !navigationPanel.hasPage();
  const [due, setDue] = createSignal(false);
  // A page's own navigation mounts a moment after the page does.
  createEffect(
    on(missing, (wanted) => {
      setDue(false);
      if (!wanted) return;
      const id = split?.handle.content().id;
      if (id && PAGES_WITHOUT_NAVIGATION.has(id)) {
        setDue(true);
        return;
      }
      const timer = setTimeout(() => setDue(true), PAGE_NAVIGATION_GRACE_MS);
      onCleanup(() => clearTimeout(timer));
    })
  );
  return (
    <Show when={missing() && due() && navigationPanel.slot()}>
      {(slot) => (
        <Portal
          mount={slot()}
          ref={(element) => {
            element.className = 'size-full';
          }}
        >
          <DebugSuspense name="SidePanel.recents">
            <HomePanelList />
          </DebugSuspense>
        </Portal>
      )}
    </Show>
  );
}
