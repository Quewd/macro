import { globalSplitManager } from '@app/signal/splitLayout';
import { useHotkeyDOMScope } from '@core/hotkey/hotkeys';
import {
  createSignal,
  type JSX,
  type ParentProps,
  Show,
  useContext,
} from 'solid-js';
import {
  type SplitFileMenuActionGroups,
  SplitPanelContext,
  type SplitPanelContextType,
} from '../split-layout/context';
import type { SplitHandle } from '../split-layout/layoutManager';
import { createOwnedSlots } from '../split-layout/utils/createOwnedSlots';

/**
 * The phone menu sits outside every pane, but a row's long-press actions
 * (the touch action sheet) act through a pane: what they open goes into the
 * front one. This lends the menu's rows the front pane, as a popover split
 * lends its content a stand-in panel.
 */
export function MobileWebMenuPanel(props: ParentProps): JSX.Element {
  const inPane = useContext(SplitPanelContext);
  return (
    <Show
      when={!inPane && globalSplitManager()?.activeSplit()}
      keyed
      fallback={props.children}
    >
      {(handle) => <FrontPanel handle={handle}>{props.children}</FrontPanel>}
    </Show>
  );
}

function FrontPanel(props: ParentProps<{ handle: SplitHandle }>) {
  const [, scopeId] = useHotkeyDOMScope(`mobile-web-menu-${props.handle.id}`);
  const [panelRef] = createSignal<HTMLElement | null>(null);
  const [contentOffsetTop, setContentOffsetTop] = createSignal(0);
  const [titleFileMenuRef, setTitleFileMenuRef] =
    createSignal<HTMLDivElement>();
  const [titleFileMenuTrigger, setTitleFileMenuTrigger] =
    createSignal<() => void>();
  const [titleFileMenuActions, setTitleFileMenuActions] =
    createSignal<SplitFileMenuActionGroups>();
  const ownedSlots = createOwnedSlots();
  const panel: SplitPanelContextType = {
    handle: props.handle,
    splitHotkeyScope: scopeId,
    isPanelActive: () => false,
    panelRef,
    panelSize: { width: null, height: null },
    contentOffsetTop,
    setContentOffsetTop,
    bottomPanel: () => undefined,
    registerBottomPanel: () => () => {},
    layoutRefs: {},
    mobileHeaderOwner: createSignal<symbol>(),
    titleFileMenuRef,
    setTitleFileMenuRef,
    titleFileMenuTrigger,
    setTitleFileMenuTrigger,
    titleFileMenuActions,
    setTitleFileMenuActions,
    replaceOwnedSlot: ownedSlots.replace,
    headerCollapser: { register: () => () => {} },
    toolbarCollapser: { register: () => () => {} },
  };
  return (
    <SplitPanelContext.Provider value={panel}>
      {props.children}
    </SplitPanelContext.Provider>
  );
}
