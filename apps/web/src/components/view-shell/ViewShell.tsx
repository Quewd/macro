import { startUiOperation } from '@app/observability/ui-operation';
import { usePreference } from '@app/preferences/use-preference';
import {
  type BreakpointThresholds,
  createSizeBreakpoints,
} from '@app/util/create-size-breakpoints';
import { FloatRegionScope } from '@components/app/mobile/float-regions/FloatRegionScope';
import { RightPanelToggle, rightPanel } from '@components/app/right-panel';
import { SplitHeaderContextMenu } from '@components/app/split-layout/components/SplitHeaderContextMenu';
import { SplitPanelContext } from '@components/app/split-layout/context';
import { useListReturn } from '@components/app/split-layout/list-return';
import { useTitleRowPadding } from '@components/app/use-title-row-padding';
import { Resize } from '@core/component/Resize';
import { activateHostedScope, registerHotkey } from '@core/hotkey/hotkeys';
import { TOKENS } from '@core/hotkey/tokens';
import { HOTKEY_SCOPE_HOST_ATTRIBUTE } from '@core/hotkey/utils';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { hasOverlayTitleBar } from '@core/util/platform';
import { createWritableMemo } from '@solid-primitives/memo';
import { mergeRefs } from '@solid-primitives/refs';
import { cn } from '@ui';
import { CollapseTransition } from '@ui/components/CollapseTransition';
import { tourTarget } from '@ui/components/Tour';
import {
  batch,
  createComputed,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  type JSX,
  Match,
  on,
  onCleanup,
  Show,
  Switch,
  splitProps,
  untrack,
  useContext,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { closeOnPick } from './close-on-pick';
import { createFrameWidth } from './create-frame-width';
import { createSidebarMotion } from './create-sidebar-motion';
import { NavigationSheet } from './NavigationSheet';
import { navigationPanel, useNavigationPanelHost } from './navigation-panel';
import { registerSplitAside } from './split-aside-registry';
import { TitleRowActions } from './title-row-actions';
import {
  createTouchTopBarInset,
  TopBarActions,
  TopBarIsland,
  TopBarTitle,
  TouchTopBarFade,
  TouchTopBarInsetProvider,
  touchTopBarInsetStyle,
  useTouchTopBarInset,
} from './touch-top-bar';
import { ViewNavigationControls } from './ViewNavigationControls';
import {
  createViewFilterOpener,
  ViewFilterOpenerContext,
} from './view-filter-opener';
import {
  useViewShellInternal,
  ViewShellContext,
  type ViewShellInternal,
  ViewShellPaneContext,
  ViewShellReturnToListContext,
} from './view-shell-context';

export {
  ViewNavigationControls,
  ViewSidebarCloseButton,
  ViewSidebarToggle,
} from './ViewNavigationControls';

import { VIEW_SHELL_TOUR } from './tour';
import {
  type AsideLayout,
  type AsideMode,
  DEFAULT_ASIDE_LAYOUT,
  DEFAULT_DETAIL_LAYOUT,
  DEFAULT_LAYOUT_BREAKPOINT,
  DEFAULT_MAIN_LAYOUT,
  DEFAULT_VIEW_SHELL_BREAKPOINT_THRESHOLDS,
  type DetailLayout,
  type DetailPlacement,
  type MainLayout,
  WIDE_TOUCH_ASIDE_SCALE,
} from './view-shell-layout';

const RESIZE_GUTTER = 1;

/** Where a shell with `asidePreferenceKey` saves whether its navigation is hidden. */
export function asideCollapsedPreferenceKey(app: string) {
  return `macro:pref:view-sidebar:collapsed:${app}`;
}

export { useViewShell, type ViewShellLayout } from './view-shell-context';

export type ViewShellRootProps = Omit<
  JSX.HTMLAttributes<HTMLDivElement>,
  'children'
> & {
  children: JSX.Element;
  /**
   * Breakpoint thresholds passed to {@link createSizeBreakpoints}.
   * Each value is a max-width number or `{ min?, max? }`.
   * Defaults to {@link DEFAULT_VIEW_SHELL_BREAKPOINT_THRESHOLDS} (`narrow: 720`).
   */
  breakpoints?: BreakpointThresholds;
  /**
   * Breakpoint key that drives aside collapse and detail narrow behavior.
   * Must exist on `breakpoints`. Defaults to `"narrow"`.
   */
  layoutBreakpoint?: string;
  /**
   * When true, Aside/Main/Detail panels expose drag gutters via Resize.
   * Defaults to false — panels still size via the Resize solver, without handles.
   */
  resizable?: boolean;
  /** Collection views keep their list beside details and put sub-view navigation
   * in a sheet on wide touch. Desktop and narrow layouts keep their own behavior. */
  contentLayout?: 'collection';
  /** Set to false when the workspace has no navigation region. */
  aside?: false | Partial<AsideLayout>;
  /**
   * Sticky navigation visibility and width, scoped to this app type rather
   * than an entry. Only the first split follows the saved visibility; other
   * splits start open. Every split opens at the last saved width; a drag
   * in one split leaves the others' current widths alone.
   */
  asidePreferenceKey?: string;
  /** Navigation starts hidden until the person opens it (saved per app type). */
  asideDefaultCollapsed?: boolean;
  /**
   * Keep navigation open while true, e.g. while Main has nothing selected and
   * only the aside offers a next step. Wide layouts dock it and withhold the
   * collapse control without touching the saved preference; narrow layouts
   * open the overlay, which stays dismissible.
   */
  asideRequired?: boolean;
  /**
   * Keep navigation docked in wide layouts, for views that are unusable
   * without it. Like `asideRequired`, it withholds the collapse control and
   * ignores the saved preference there; narrow layouts still start with the
   * overlay closed.
   */
  asidePinned?: boolean;
  /**
   * For a view whose aside holds its entity list and whose Main shows the
   * entity open from it. Narrow layouts then show one of them at full width
   * instead of the navigation overlay: the list until `open`, then Main, with
   * a back button that calls `onBack` in place of Show navigation.
   */
  asideList?: { open: boolean; onBack: () => void };
  main?: Partial<MainLayout>;
  detail?: Partial<DetailLayout>;
  /** Controlled detail open state. Omit for uncontrolled. */
  detailOpen?: boolean;
  /** Uncontrolled initial open state when `detailOpen` is omitted. */
  defaultDetailOpen?: boolean;
  onDetailOpenChange?: (open: boolean) => void;
};

/**
 * Root of one workspace. Owns measurement, panel track, detail open-state,
 * and layout context. Renders a plain div. Landmark elements come from
 * ViewSidebar and Main.
 */
function Root(props: ViewShellRootProps) {
  const [local, rest] = splitProps(props, [
    'children',
    'class',
    'breakpoints',
    'layoutBreakpoint',
    'resizable',
    'contentLayout',
    'aside',
    'asidePreferenceKey',
    'asideDefaultCollapsed',
    'asideRequired',
    'asidePinned',
    'asideList',
    'main',
    'detail',
    'detailOpen',
    'defaultDetailOpen',
    'onDetailOpenChange',
  ]);

  const panel = useContext(SplitPanelContext);
  // A view opened beside another split starts with navigation, as any split
  // above the layout breakpoint does, then keeps that split's choice as the
  // split moves between views; only the primary split follows, and writes,
  // the saved preference.
  const secondarySplit =
    local.asidePreferenceKey !== undefined &&
    panel !== undefined &&
    !untrack(panel.handle.isFirst);
  const [wideAsideCollapsed, setWideAsideCollapsed] = secondarySplit
    ? (panel?.navigationCollapsed ?? createSignal(false))
    : local.asidePreferenceKey
      ? usePreference(asideCollapsedPreferenceKey(local.asidePreferenceKey), {
          default: local.asideDefaultCollapsed ?? false,
        })
      : createSignal(false);
  // A width the user drags to holds only while the panel stays open: every
  // panel opens at the one default width, every time. Never stored.
  const [chosenAsideWidth, setChosenAsideWidth] = createSignal<number>();
  const hosted = useNavigationPanelHost();
  const id = createUniqueId();
  const [root, setRoot] = createSignal<HTMLDivElement>();
  const [navigationTrigger, setNavigationTrigger] =
    createSignal<HTMLButtonElement>();
  const animateSidebar = createSidebarMotion(root);
  const width = createFrameWidth(root);

  const thresholds = (): BreakpointThresholds =>
    local.breakpoints ?? DEFAULT_VIEW_SHELL_BREAKPOINT_THRESHOLDS;
  const layoutKey = () => {
    const key = local.layoutBreakpoint ?? DEFAULT_LAYOUT_BREAKPOINT;
    if (!(key in thresholds())) {
      throw new Error(
        `ViewShell layoutBreakpoint "${key}" is not defined in breakpoints`
      );
    }
    return key;
  };

  const asideScale = () =>
    isTouchDevice() && !atLayoutBreakpoint() ? WIDE_TOUCH_ASIDE_SCALE : 1;
  const asideLayout = (): AsideLayout => {
    const layout = { ...DEFAULT_ASIDE_LAYOUT, ...(local.aside || {}) };
    const chosen = chosenAsideWidth();
    // Store widths in desktop units so fold/unfold and device changes don't compound scaling.
    const preferred =
      chosen !== undefined && Number.isFinite(chosen)
        ? Math.min(layout.max, Math.max(layout.min, chosen))
        : layout.width;
    const scale = asideScale();
    return {
      ...layout,
      width: preferred * scale,
      min: layout.min * scale,
      max: layout.max * scale,
      preserveDuringResize: scale !== 1 ? true : layout.preserveDuringResize,
    };
  };

  const navigationSheet = () =>
    local.contentLayout === 'collection' && isTouchDevice();
  const collectionLayout = () => navigationSheet() && !atLayoutBreakpoint();
  // Custom reading panes declare a root Detail; CollectionPanes owns its
  // nested columns so its list and editor can survive breakpoint changes.
  const collectionColumns = () =>
    collectionLayout() && local.detail !== undefined;
  const mainLayout = (): MainLayout => ({
    ...DEFAULT_MAIN_LAYOUT,
    ...local.main,
    ...(collectionColumns()
      ? {
          width:
            local.main?.width ??
            DEFAULT_ASIDE_LAYOUT.width * WIDE_TOUCH_ASIDE_SCALE,
          min: 320,
          max: local.main?.max ?? 720,
        }
      : {}),
  });

  const detailLayout = (): DetailLayout => ({
    ...DEFAULT_DETAIL_LAYOUT,
    ...local.detail,
    ...(collectionColumns()
      ? {
          initialWidth: 'auto' as const,
          min: 320,
          max: 4000,
          whenNarrow: 'hide' as const,
        }
      : {}),
  });

  const controlled = () => local.detailOpen !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = createSignal(
    local.defaultDetailOpen ?? false
  );

  const isOpen = () =>
    collectionColumns() ||
    (controlled() ? (local.detailOpen ?? false) : uncontrolledOpen());

  const setOpen = (next: boolean) => {
    if (isOpen() === next) return;
    if (!controlled()) setUncontrolledOpen(next);
    local.onDetailOpenChange?.(next);
  };

  const resizable = () => local.resizable ?? false;
  const breakpoints = createSizeBreakpoints(width, thresholds);

  const atLayoutBreakpoint = () => {
    const match = breakpoints[layoutKey()];
    return match ? match() : false;
  };

  // Retain the docked panel only while its narrow-layout exit is animating.
  const [asideHost, setAsideHost] = createSignal<
    'docked' | 'closing' | 'overlay'
  >(untrack(atLayoutBreakpoint) ? 'overlay' : 'docked');
  const asideRequired = () => local.asideRequired ?? false;
  const [sheetOpen, setSheetOpen] = createWritableMemo<boolean>(
    on(collectionLayout, () => false)
  );
  // Each narrow layout starts closed, independently of the saved wide layout,
  // unless navigation is required, which opens the overlay until dismissed.
  const [narrowAsideOpen, setNarrowAsideOpen] = createWritableMemo<boolean>(
    on([atLayoutBreakpoint, asideRequired], ([, required]) => required)
  );
  // Only a docked aside can be pinned open: a pinned overlay would hide Main
  // behind a backdrop with no way to dismiss it.
  const asidePinned = () =>
    (asideRequired() || (local.asidePinned ?? false)) &&
    !atLayoutBreakpoint() &&
    !collectionLayout();
  // A list aside takes turns with Main in narrow layouts rather than
  // overlaying it, so the overlay and its open state don't apply there.
  const narrowList = (): 'list' | 'main' | undefined => {
    if (
      hosted() ||
      !local.asideList ||
      local.aside === false ||
      !atLayoutBreakpoint()
    ) {
      return undefined;
    }
    return local.asideList.open ? 'main' : 'list';
  };

  const asideMode = (): AsideMode => {
    // The window's panel is beside this shell, so it takes no room here.
    if (hosted()) return 'collapsed';
    if (collectionLayout()) return sheetOpen() ? 'docked' : 'collapsed';
    const list = narrowList();
    if (list) return list === 'list' ? 'docked' : 'collapsed';

    return local.aside === false ||
      (atLayoutBreakpoint()
        ? !narrowAsideOpen()
        : wideAsideCollapsed() && !asidePinned())
      ? 'collapsed'
      : 'docked';
  };
  const asideOverlay = () =>
    (atLayoutBreakpoint() || collectionLayout()) &&
    !narrowList() &&
    asideMode() === 'docked';

  const setAsideOpen = (open: boolean) => {
    if (hosted()) {
      navigationPanel.setOpen(open);
      return;
    }
    if (collectionLayout()) {
      if (sheetOpen() === open) return;
      const operation = startUiOperation('workspace.navigation-sheet', {
        attributes: { 'navigation.open': open },
      });
      setSheetOpen(open);
      operation.afterPaint();
      return;
    }
    if (narrowList()) return;
    if (!open && asidePinned()) return;
    // Closing forgets a dragged width; it reopens at the default.
    if (!open) setChosenAsideWidth(undefined);
    // Repeated requests must not cancel an exit that still owns host cleanup.
    if (open === (asideMode() === 'docked')) return;
    animateSidebar(() => {
      if (atLayoutBreakpoint()) {
        // An explicit overlay replaces an unfinished docked exit.
        if (open) setAsideHost('overlay');
        setNarrowAsideOpen(open);
      } else setWideAsideCollapsed(!open);
    });
  };
  // Keep the last measured breakpoint while the view is detached or hidden.
  const measuredLayoutBreakpoint = createMemo<boolean | undefined>(
    (previous) => {
      const currentWidth = width();
      return currentWidth === undefined || currentWidth <= 0
        ? previous
        : atLayoutBreakpoint();
    }
  );
  // Measure the old host before the slots react to a breakpoint transition.
  createComputed(
    on(measuredLayoutBreakpoint, (narrow, previous) => {
      if (narrow === undefined || narrow === previous) return;
      // The first measurable layout is not a user-initiated resize.
      if (previous === undefined) {
        setAsideHost(narrow ? 'overlay' : 'docked');
        return;
      }
      const docked = Array.from(
        root()?.querySelectorAll<HTMLElement>(
          ':scope > [data-resize-zone] > [data-resize-panel]'
        ) ?? []
      ).find((panel) => panel.querySelector('[data-view-shell-aside]'));
      const retain =
        narrow &&
        !local.asideList &&
        !asideRequired() &&
        !!docked &&
        !docked.classList.contains('hidden');
      animateSidebar(
        () => {
          if (!narrow) setAsideHost('docked');
          else setAsideHost(retain ? 'closing' : 'overlay');
        },
        () => {
          if (narrow) setAsideHost('overlay');
        }
      );
    })
  );
  // Pin changes animate the current docked host, but cannot interrupt its exit.
  createComputed(
    on(
      [() => local.asidePinned, asideRequired],
      () => {
        if (!atLayoutBreakpoint()) animateSidebar(() => {});
        else if (asideRequired()) {
          animateSidebar(() => setAsideHost('overlay'));
        }
      },
      { defer: true }
    )
  );

  const canFitInlineDetail = () => {
    const currentWidth = width();
    if (currentWidth === undefined) return false;

    const asideMin =
      asideMode() === 'docked' && !asideOverlay() ? asideLayout().min : 0;
    const panelCount = asideMode() === 'docked' && !asideOverlay() ? 3 : 2;
    const minimumWidth =
      asideMin +
      mainLayout().min +
      detailLayout().min +
      (panelCount - 1) * RESIZE_GUTTER;
    return currentWidth >= minimumWidth;
  };

  const placement = (): DetailPlacement => {
    if (!isOpen()) return 'hidden';
    if (!atLayoutBreakpoint() && canFitInlineDetail()) return 'inline';

    const whenNarrow = detailLayout().whenNarrow;
    return whenNarrow === 'hide' ? 'hidden' : whenNarrow;
  };

  const value: ViewShellInternal = {
    id,
    root,
    width,
    breakpoints,
    atLayoutBreakpoint,
    asideHost: () => (navigationSheet() ? 'sheet' : asideHost()),
    collectionLayout,
    hosted,
    navigationTrigger,
    registerNavigationTrigger: (element) => {
      setNavigationTrigger(element);
      onCleanup(() =>
        setNavigationTrigger((current) =>
          current === element ? undefined : current
        )
      );
    },
    hasAsideList: () => !!local.asideList && local.aside !== false,
    narrowList,
    returnToList: () => local.asideList?.onBack(),
    chooseAsideWidth: (width) => setChosenAsideWidth(width / asideScale()),
    aside: {
      layout: asideLayout,
      mode: asideMode,
      isCollapsed: () =>
        hosted() ? !navigationPanel.isOpen() : asideMode() === 'collapsed',
      canCollapse: () =>
        hosted() ||
        (local.asidePreferenceKey !== undefined &&
          local.aside !== false &&
          !asidePinned() &&
          !narrowList()),
      isOverlay: asideOverlay,
      isSheet: navigationSheet,
      fillsShell: () => narrowList() === 'list',
      collapse: () => setAsideOpen(false),
      expand: () => setAsideOpen(true),
      toggle: () => {
        if (value.aside.isCollapsed()) value.aside.expand();
        else value.aside.collapse();
      },
    },
    main: {
      layout: mainLayout,
    },
    detail: {
      layout: detailLayout,
      isOpen,
      placement,
      open: () => {
        setOpen(true);
      },
      close: () => {
        setOpen(false);
      },
      toggle: () => {
        setOpen(!isOpen());
      },
    },
  };

  // An item that has taken a narrow list's place goes back as Back does.
  useListReturn(() =>
    narrowList() === 'main' ? local.asideList?.onBack : undefined
  );

  // The window chrome's panel toggle acts on the active split's navigation.
  if (panel && !panel.isInlinePreview)
    onCleanup(registerSplitAside(panel.handle.id, value.aside));

  if (panel) {
    registerHotkey({
      // Cmd+Shift+S does the same from the global scope (GlobalHotkeys), so
      // a split-scope command on that key that does not apply falls through.
      hotkey: 'cmd+.',
      hotkeyToken: TOKENS.workspace.toggleNavigation,
      scopeId: panel.splitHotkeyScope,
      description: 'Toggle navigation',
      condition: () => panel.isPanelActive() && value.aside.canCollapse(),
      runWithInputFocused: true,
      keyDownHandler: () => {
        value.aside.toggle();
        return true;
      },
    });
  }

  const filterOpener = createViewFilterOpener();
  return (
    <ViewShellContext.Provider value={value}>
      <ViewFilterOpenerContext.Provider value={filterOpener}>
        <div
          {...rest}
          ref={setRoot}
          class={cn(
            '@container/view-shell relative size-full min-h-0 min-w-0',
            local.class
          )}
          data-view-shell=""
          data-view-shell-layout={
            atLayoutBreakpoint() ? layoutKey() : undefined
          }
        >
          <Resize.Zone
            direction="horizontal"
            gutter={RESIZE_GUTTER}
            showTouchDividers={isTouchDevice() && !atLayoutBreakpoint()}
            resizable={resizable()}
          >
            {local.children}
          </Resize.Zone>
        </div>
      </ViewFilterOpenerContext.Provider>
    </ViewShellContext.Provider>
  );
}

/**
 * Sizing region for navigation. Renders a div, not aside.
 * ViewSidebar.Root inside keeps the landmark.
 */
function Aside(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const ws = useViewShellInternal();
  return (
    <ViewShellPaneContext.Provider value="aside">
      <Switch>
        <Match when={ws.hosted() && navigationPanel.slot()}>
          {(slot) => <HostedAside panelSlot={slot()} {...props} />}
        </Match>
        <Match when={ws.asideHost() === 'sheet'}>
          <NavigationSheet {...props} />
        </Match>
        <Match when={ws.narrowList()}>
          <NarrowListAside {...props} />
        </Match>
        <Match when={true}>
          <AsideHost {...props} />
        </Match>
      </Switch>
    </ViewShellPaneContext.Provider>
  );
}

/**
 * The view's navigation in the window's one panel, between its destinations
 * and its footer. It is the view's own there too: its shortcuts work, and
 * focus in it makes the view's split the active one.
 */
function HostedAside(
  props: JSX.HTMLAttributes<HTMLDivElement> & { panelSlot: HTMLElement }
) {
  const [local, rest] = splitProps(props, ['children', 'class', 'panelSlot']);
  const split = useContext(SplitPanelContext);
  onCleanup(navigationPanel.addPage());
  const host = (element: HTMLDivElement) => {
    element.className = 'absolute inset-0';
    if (!split) return;
    element.setAttribute(HOTKEY_SCOPE_HOST_ATTRIBUTE, split.splitHotkeyScope);
    const onFocusIn = () => {
      activateHostedScope(split.splitHotkeyScope);
      split.handle.activate();
    };
    element.addEventListener('focusin', onFocusIn);
    onCleanup(() => element.removeEventListener('focusin', onFocusIn));
  };
  return (
    <Portal mount={local.panelSlot} ref={host}>
      <div
        {...rest}
        ref={tourTarget(VIEW_SHELL_TOUR.aside)}
        // Rows and lists that paint the page's surface take the panel's here.
        class={cn(
          'size-full min-h-0 min-w-0 [--color-panel:var(--color-page)]',
          local.class,
          'bg-page'
        )}
        data-view-shell-aside=""
      >
        {local.children}
      </div>
    </Portal>
  );
}

/**
 * A narrow list fills the shell over Main, which waits beneath it. While an
 * entity is open the list stays mounted but hidden, so it keeps its scroll.
 */
function NarrowListAside(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  const ws = useViewShellInternal();
  const asideTarget = tourTarget(VIEW_SHELL_TOUR.aside);
  const hidden = () => ws.narrowList() === 'main';
  let list: HTMLDivElement | undefined;

  // Back leaves with the entity it was on; hand focus to the list, unless
  // the user has already moved it outside this view.
  createEffect(
    on(
      hidden,
      (isHidden) => {
        if (isHidden || !list) return;
        const active = document.activeElement;
        const shell = list.closest('[data-view-shell]');
        // Removing a focused scope hands focus to the pane around this view.
        const focusLost =
          !active || active === document.body || active.contains(shell);
        if (!focusLost && !shell?.contains(active)) return;
        if (list.contains(active)) return;

        list.focus({ preventScroll: true });
      },
      { defer: true }
    )
  );

  return (
    <div
      {...rest}
      ref={(element) => {
        list = element;
        asideTarget(element);
      }}
      tabIndex={-1}
      class={cn(
        'absolute inset-0 z-20 min-h-0 bg-panel outline-none',
        hidden() && 'invisible',
        local.class
      )}
      data-view-shell-aside=""
      inert={hidden()}
      aria-hidden={hidden()}
    >
      {local.children}
    </div>
  );
}

/** Docked or overlay navigation, whichever the layout hosts. */
function AsideHost(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  const ws = useViewShellInternal();
  const asideTarget = tourTarget(VIEW_SHELL_TOUR.aside);
  // Main's width after this mount's last drag; only the aside width is saved.
  const [resizedMainWidth, setResizedMainWidth] = createSignal<number>();
  const preferredWidth = () => ws.aside.layout().width;
  const onWidthChangeEnd = (width: number) => {
    const shellWidth = ws.width();
    // A drag also chooses how much space Main gives up. Keeping its old soft
    // preference would immediately undo a drag made in a constrained shell.
    const mainWidth =
      shellWidth !== undefined && ws.detail.placement() !== 'inline'
        ? shellWidth - RESIZE_GUTTER - width
        : undefined;
    batch(() => {
      ws.chooseAsideWidth(width);
      setResizedMainWidth(mainWidth);
    });
  };
  const redistributionPreferredSize = () => {
    const layout = ws.aside.layout();
    const width = preferredWidth();
    if (layout.preserveDuringResize !== false) return width;

    const shellWidth = ws.width();
    const mainLayout = ws.main.layout();
    if (
      shellWidth === undefined ||
      mainLayout.preferredWidth === undefined ||
      ws.detail.placement() === 'inline'
    ) {
      return width;
    }

    const availableForAside =
      shellWidth -
      RESIZE_GUTTER -
      Math.max(
        Math.min(mainLayout.preferredWidth, resizedMainWidth() ?? Infinity),
        mainLayout.min
      );

    return Math.min(width, Math.max(layout.min, availableForAside));
  };

  const split = useContext(SplitPanelContext);
  const underWindowControls = () =>
    hasOverlayTitleBar() &&
    split?.handle.isFirst() === true &&
    !split.isInlinePreview;

  let overlayAside: HTMLDivElement | undefined;
  const overlayWidth = () =>
    Math.min(preferredWidth(), ws.width() ?? preferredWidth());

  // Layout owns the host: closing an overlay must not mount a second sidebar
  // while its exit animation is still retaining the first one.
  return (
    <Show
      when={ws.asideHost() === 'overlay'}
      fallback={
        <Resize.Panel
          id={`${ws.id}-aside`}
          index={0}
          minSize={ws.aside.layout().min}
          maxSize={ws.aside.layout().max}
          redistributionPreferredSize={redistributionPreferredSize()}
          target={{ kind: 'px', px: preferredWidth() }}
          collapsed={() =>
            ws.atLayoutBreakpoint()
              ? ws.asideHost() === 'closing'
              : ws.aside.isCollapsed()
          }
          onSizeChangeEnd={onWidthChangeEnd}
        >
          <div
            {...rest}
            ref={asideTarget}
            class={cn(
              // Navigation shares the rail's colour; the page meets it with
              // its own darker surface, no line.
              'size-full min-h-0 min-w-0 not-touch:bg-page',
              // The window buttons float over the first split's navigation.
              underWindowControls() && 'pt-[44px]',
              local.class
            )}
            data-view-shell-aside=""
            inert={ws.atLayoutBreakpoint() || ws.aside.isCollapsed()}
            aria-hidden={ws.atLayoutBreakpoint() || ws.aside.isCollapsed()}
          >
            {local.children}
          </div>
        </Resize.Panel>
      }
    >
      <CollapseTransition
        open={ws.aside.isOverlay()}
        axis="width"
        container={() => overlayAside}
      >
        <div
          class="absolute inset-0 z-20"
          onKeyDown={(event) => {
            // Portaled menus own Escape even though Solid bubbles through here.
            if (
              event.key === 'Escape' &&
              !event.defaultPrevented &&
              event.currentTarget.contains(event.target as Node) &&
              !(event.target as Element).closest(
                '[aria-haspopup][aria-expanded="true"]'
              )
            ) {
              event.stopPropagation();
              ws.aside.collapse();
            }
          }}
        >
          <button
            type="button"
            aria-label="Close navigation backdrop"
            class="absolute inset-0 bg-modal-overlay"
            onClick={ws.aside.collapse}
          />
          <div
            {...rest}
            class={cn(
              'relative h-full max-w-full bg-panel shadow-menu',
              local.class
            )}
            ref={(element) => {
              overlayAside = element;
              asideTarget(element);
              // Picking a row closes phone navigation, the way a chat app's
              // drawer does.
              onCleanup(closeOnPick(element, () => ws.aside.collapse()));
            }}
            style={{ width: `${overlayWidth()}px` }}
            data-view-shell-aside=""
          >
            {/* Keep text at its resting width while the outer frame reveals it. */}
            <div class="h-full" style={{ width: `${overlayWidth()}px` }}>
              {local.children}
            </div>
          </div>
        </div>
      </CollapseTransition>
    </Show>
  );
}

type ViewShellMainProps = JSX.HTMLAttributes<HTMLElement> & {
  /** Called with the solved width after a drag beside an inline detail. */
  onWidthChangeEnd?: (width: number) => void;
};

function Main(props: ViewShellMainProps) {
  const [local, rest] = splitProps(props, [
    'children',
    'class',
    'ref',
    'style',
    'onWidthChangeEnd',
  ]);
  const ws = useViewShellInternal();
  const enclosingReturnToList = useContext(ViewShellReturnToListContext);
  // While Main has taken the list's place, a view nested in it (the Calendar
  // a notification opens) offers Back to the list in place of its own
  // navigation, as a collection detail does.
  const returnToList = () =>
    ws.narrowList() === 'main' ? ws.returnToList : enclosingReturnToList?.();
  const [frame, setFrame] = createSignal<HTMLElement>();
  const topBarInset = createTouchTopBarInset();
  // Main keeps the panel's inset (lists reserve their own) unless a
  // floating top bar covers it.
  const mainStyle = () => {
    const inset = touchTopBarInsetStyle(topBarInset.height());
    if (!inset) return local.style;
    if (typeof local.style === 'string') return local.style;
    return { ...local.style, ...inset };
  };
  const layout = ws.main.layout;
  const target = () => {
    const width = layout().width;
    if (ws.detail.placement() !== 'inline' || width === undefined) {
      return undefined;
    }
    return { kind: 'px' as const, px: width };
  };
  // The detail joins with a share of its own, which would otherwise shrink
  // Main's. Holding the width through automatic layouts leaves the detail
  // what is left; in a tight shell Main gives way before the aside does.
  const widthBesideDetail = () => {
    const width = layout().width;
    const shellWidth = ws.width();
    if (
      ws.detail.placement() !== 'inline' ||
      width === undefined ||
      shellWidth === undefined
    ) {
      return undefined;
    }

    const asideDocked = ws.aside.mode() === 'docked' && !ws.aside.isOverlay();
    const asideWidth = asideDocked
      ? ws.aside.layout().width + RESIZE_GUTTER
      : 0;
    const availableForMain =
      shellWidth - asideWidth - RESIZE_GUTTER - ws.detail.layout().min;

    return Math.min(width, Math.max(layout().min, availableForMain));
  };

  return (
    <Resize.Panel
      id={`${ws.id}-main`}
      index={1}
      minSize={layout().min}
      maxSize={ws.detail.placement() === 'inline' ? layout().max : undefined}
      redistributionPreferredSize={widthBesideDetail()}
      target={target()}
      onSizeChangeEnd={local.onWidthChangeEnd}
    >
      <ViewShellPaneContext.Provider value="main">
        <FloatRegionScope
          anchor={frame}
          active={() => ws.narrowList() !== 'list'}
        >
          <TouchTopBarInsetProvider value={topBarInset.value}>
            <main
              {...rest}
              ref={mergeRefs(
                setFrame,
                local.ref,
                tourTarget(VIEW_SHELL_TOUR.main)
              )}
              class={cn(
                'flex size-full min-h-0 min-w-0 flex-col',
                topBarInset.height() > 0 && 'touch:relative',
                local.class
              )}
              style={mainStyle()}
              data-view-shell-main=""
              inert={ws.narrowList() === 'list'}
              aria-hidden={ws.narrowList() === 'list'}
            >
              <ViewShellReturnToListContext.Provider value={returnToList}>
                {local.children}
              </ViewShellReturnToListContext.Provider>
              <TouchTopBarFade height={topBarInset.height()} />
            </main>
          </TouchTopBarInsetProvider>
        </FloatRegionScope>
      </ViewShellPaneContext.Provider>
    </Resize.Panel>
  );
}

/** A desktop title row's own left padding (`not-touch:pl-3`). */
const TITLE_ROW_PADDING = 12;

function TopBar(
  props: JSX.HTMLAttributes<HTMLDivElement> & {
    floating?: boolean;
    /** Render this explicit mobile composition in the pane's floating chrome. */
    touch?: boolean;
    /** Replaces automatic navigation when the host owns the leading action. */
    navigation?: JSX.Element;
    /** The page draws its whole right end itself; only the panel toggle follows. */
    ownActions?: boolean;
  }
) {
  const [local, rest] = splitProps(props, [
    'children',
    'class',
    'ref',
    'floating',
    'touch',
    'navigation',
    'ownActions',
  ]);
  const [bar, setBar] = createSignal<HTMLDivElement>();
  // On touch the bar floats over its pane as islands, like a standalone
  // split header; `floating` bars are positioned by their own layout.
  const inset = useTouchTopBarInset(bar, () => !local.floating);
  const floats = inset.floats;
  const ws = useContext(ViewShellContext);
  const pane = useContext(ViewShellPaneContext);
  const split = useContext(SplitPanelContext);
  // A title row under the window's controls starts its content past them.
  const besideWindowControls = useTitleRowPadding(bar, TITLE_ROW_PADDING);
  // The far top-right opens and closes the window's third panel, from the
  // title row of the split nearest it.
  const showsRightPanelToggle = () =>
    !isTouchDevice() &&
    !split?.isInlinePreview &&
    split?.handle.isLast?.() !== false &&
    (pane !== 'main' || !ws?.detail.isOpen()) &&
    !rightPanel.isOpen();
  return (
    <SplitHeaderContextMenu>
      <div
        {...rest}
        ref={mergeRefs(setBar, local.ref, tourTarget(VIEW_SHELL_TOUR.topBar))}
        data-title-row=""
        data-tauri-drag-region
        class={cn(
          '@container/split-header relative z-10 flex h-12 min-w-0 shrink-0 items-center gap-1 px-2 py-3 not-touch:gap-2 not-touch:py-2 not-touch:pl-3 touch:hidden',
          // A soft fade under the title row, as content scrolls beneath it.
          'not-touch:after:pointer-events-none not-touch:after:absolute not-touch:after:inset-x-0 not-touch:after:top-full not-touch:after:h-4 not-touch:after:bg-linear-to-b not-touch:after:from-panel not-touch:after:to-transparent',
          // One row with the window's traffic lights, centred on them.
          hasOverlayTitleBar() && 'not-touch:h-11',
          local.touch && 'touch:flex',
          local.class,
          // The measured phone header (index.css --mobile-header-*): 44px
          // buttons 20px from each edge, centred 22px under the safe area.
          floats() &&
            'touch:pointer-events-none touch:absolute touch:inset-x-0 touch:top-0 touch:z-split-panel-chrome touch:h-auto touch:min-h-0 touch:gap-2 touch:px-(--mobile-header-edge) touch:pt-(--safe-top) touch:pb-3'
        )}
        style={
          floats() && inset.offset() > 0
            ? { top: `${inset.offset()}px`, 'padding-top': '0px' }
            : besideWindowControls() !== undefined
              ? { 'padding-left': `${besideWindowControls()}px` }
              : undefined
        }
        data-view-shell-top-bar=""
        data-mobile-header-bar={floats() ? '' : undefined}
      >
        {local.navigation ?? <ViewNavigationControls />}
        {/* Desktop's title row ends in icons only (ChatGPT's): More, Share,
            the page's other controls behind one button, then the side
            panel's toggle. */}
        <Show
          when={
            !isTouchDevice() && !split?.isInlinePreview && !local.ownActions
          }
          fallback={
            <>
              {local.children}
              <Show when={showsRightPanelToggle()}>
                <RightPanelToggle class="not-touch:-mr-1" />
              </Show>
            </>
          }
        >
          <TitleRowActions
            trailing={
              <Show when={showsRightPanelToggle()}>
                <RightPanelToggle class="not-touch:-mr-1" />
              </Show>
            }
          >
            {local.children}
          </TitleRowActions>
        </Show>
      </div>
    </SplitHeaderContextMenu>
  );
}

function Header(props: JSX.HTMLAttributes<HTMLElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  return (
    <header
      {...rest}
      class={cn(
        'shrink-0 px-4 py-4 touch:px-(--mobile-chrome-gutter) touch:pt-[calc(var(--mobile-content-inset-top,var(--safe-top,0px))+0.5rem)]',
        local.class
      )}
      data-view-shell-header=""
    >
      {local.children}
    </header>
  );
}

function Content(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['children', 'class']);
  const ws = useViewShellInternal();

  return (
    <Show when={ws.detail.placement() !== 'replace'}>
      <div
        {...rest}
        class={cn('min-h-0 min-w-0 flex-1', local.class)}
        data-view-shell-content=""
      >
        {local.children}
      </div>
    </Show>
  );
}

function Detail(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, rest] = splitProps(props, ['children', 'class', 'ref']);
  const ws = useViewShellInternal();
  const [frame, setFrame] = createSignal<HTMLElement>();
  const setDetailFrame = (element: HTMLDivElement) => {
    setFrame(element);
    onCleanup(() =>
      setFrame((current) => (current === element ? undefined : current))
    );
  };
  const layout = ws.detail.layout;
  const target = () => {
    const initialWidth = layout().initialWidth;
    if (initialWidth === 'auto') return undefined;
    return {
      kind: 'px' as const,
      px: initialWidth ?? layout().width,
    };
  };
  const topBarInset = createTouchTopBarInset();

  return (
    <ViewShellPaneContext.Provider value="detail">
      <FloatRegionScope
        anchor={frame}
        active={() => ws.detail.placement() !== 'hidden'}
      >
        <TouchTopBarInsetProvider value={topBarInset.value}>
          <Switch>
            <Match when={ws.detail.placement() === 'inline'}>
              <Resize.Panel
                id={`${ws.id}-detail`}
                index={2}
                minSize={layout().min}
                maxSize={layout().max}
                target={target()}
              >
                <div
                  {...rest}
                  ref={mergeRefs(setDetailFrame, local.ref)}
                  class={cn('relative size-full min-h-0 min-w-0', local.class)}
                  style={touchTopBarInsetStyle(topBarInset.height(), '0px')}
                  data-view-shell-detail=""
                  data-view-shell-detail-placement="inline"
                >
                  {local.children}
                  <TouchTopBarFade height={topBarInset.height()} />
                </div>
              </Resize.Panel>
            </Match>
            <Match when={ws.detail.placement() === 'overlay'}>
              <div
                {...rest}
                ref={mergeRefs(setDetailFrame, local.ref)}
                class={cn(
                  'absolute inset-y-0 right-0 z-10 min-h-0 border-l border-edge-frame bg-panel shadow-menu',
                  local.class
                )}
                style={{
                  width: `${layout().width}px`,
                  'max-width': '100%',
                  ...touchTopBarInsetStyle(topBarInset.height()),
                }}
                data-view-shell-detail=""
                data-view-shell-detail-placement="overlay"
              >
                {local.children}
                <TouchTopBarFade height={topBarInset.height()} />
              </div>
            </Match>
            <Match when={ws.detail.placement() === 'replace'}>
              <div
                {...rest}
                ref={mergeRefs(setDetailFrame, local.ref)}
                class={cn('absolute inset-0 z-10 min-h-0 min-w-0', local.class)}
                style={touchTopBarInsetStyle(topBarInset.height())}
                data-view-shell-detail=""
                data-view-shell-detail-placement="replace"
              >
                {local.children}
                <TouchTopBarFade height={topBarInset.height()} />
              </div>
            </Match>
          </Switch>
        </TouchTopBarInsetProvider>
      </FloatRegionScope>
    </ViewShellPaneContext.Provider>
  );
}

export const ViewShell = Object.assign(Root, {
  Root,
  Aside,
  Main,
  TopBar,
  TopBarIsland,
  TopBarTitle,
  TopBarActions,
  Header,
  Content,
  Detail,
});
