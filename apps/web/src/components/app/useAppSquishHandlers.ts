import { isMobileWeb } from '@core/mobile/isMobileWeb';
import { isNativeMobilePlatform } from '@core/mobile/isNativeMobilePlatform';
import {
  KEYBOARD_MIN_INSET,
  layoutKeyboardInset,
  learnRestingGap,
  type RestingGaps,
  restingGapFor,
  viewportOrientation,
} from '@core/mobile/keyboardInset';
import {
  restingKeyboardGap,
  setRestingKeyboardGap,
  setVirtualKeyboardHeight,
  setVirtualKeyboardVisible,
  virtualKeyboardHeight,
  virtualKeyboardVisible,
} from '@core/mobile/virtualKeyboard';
import { isEditableInput } from '@core/util/isEditableInput';
import { isPlatform } from '@core/util/platform';
import { isIOS } from '@solid-primitives/platform';
import { createEffect, onCleanup, onMount } from 'solid-js';

const ACTIVE_ELEMENT_POLL_INTERVAL_MS = 1000;

/**
 * A `keyboardWillShow` / `keyboardWillHide` event as dispatched by the native
 * virtual keyboard bridge. `detail` is native-supplied, so it is read
 * defensively rather than trusted: it is absent on hide, and `CustomEvent`
 * leaves it `null` whenever the dispatcher omits it.
 */
type VirtualKeyboardEvent = CustomEvent<{
  height?: number;
  duration?: number;
} | null>;

declare global {
  interface WindowEventMap {
    keyboardWillShow: VirtualKeyboardEvent;
    keyboardWillHide: VirtualKeyboardEvent;
  }
}

/** Touch phone/tablet browsers (e.g. Android Chrome); not a resized desktop window. */
function isCoarsePointerWeb() {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(pointer: coarse)').matches === true
  );
}

function getViewportHeight() {
  return window.visualViewport?.height ?? window.innerHeight;
}

function resetVirtualKeyboardState() {
  document.documentElement.style.setProperty('--dvh', '1dvh');
  document.documentElement.style.setProperty(
    '--virtual-keyboard-height',
    '0px'
  );
  setVirtualKeyboardVisible(false);
  setVirtualKeyboardHeight(0);
}

function createActiveElementPolling(onActiveElementLost: () => void) {
  let activeElementPollIntervalId: number | undefined;

  const stop = () => {
    if (activeElementPollIntervalId === undefined) return;

    window.clearInterval(activeElementPollIntervalId);
    activeElementPollIntervalId = undefined;
  };

  const start = () => {
    if (activeElementPollIntervalId !== undefined) return;

    activeElementPollIntervalId = window.setInterval(() => {
      if (!virtualKeyboardVisible()) {
        stop();
        return;
      }

      if (!isEditableInput(document.activeElement)) {
        onActiveElementLost();
      }
    }, ACTIVE_ELEMENT_POLL_INTERVAL_MS);
  };

  return { start, stop };
}

/**
 * Functionality for responding to virtual keyboard appearance in web app and native mobile app.
 */
export function useAppSquishHandlers() {
  if (isPlatform('android')) {
    // Native Android insets are owned by TauriProvider, including login routes.
    return;
  }
  if (isNativeMobilePlatform()) {
    let activeElementPolling: ReturnType<typeof createActiveElementPolling>;

    function resetNativeVirtualKeyboardState() {
      activeElementPolling.stop();
      resetVirtualKeyboardState();
    }

    activeElementPolling = createActiveElementPolling(
      resetNativeVirtualKeyboardState
    );

    const syncNativeViewport = () => {
      if (!virtualKeyboardVisible()) return;
      // A fold or rotation can resize the view without another keyboard event.
      const height = Math.max(0, getViewportHeight() - virtualKeyboardHeight());
      document.documentElement.style.setProperty('--dvh', `${height * 0.01}px`);
    };

    const handleKeyboardWillShow = (event: VirtualKeyboardEvent) => {
      activeElementPolling.start();
      document.documentElement.style.setProperty(
        '--virtual-keyboard-height',
        `${event.detail?.height ?? 0}px`
      );
      setVirtualKeyboardVisible(true);
      setVirtualKeyboardHeight(event.detail?.height ?? 0);
      syncNativeViewport();
    };

    const handleKeyboardWillHide = () => {
      resetNativeVirtualKeyboardState();
    };

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        !isEditableInput(document.activeElement)
      ) {
        resetNativeVirtualKeyboardState();
      }
    };

    onMount(() => {
      document.documentElement.style.setProperty(
        '--virtual-keyboard-height',
        '0px'
      );
      document.documentElement.style.setProperty('--dvh', '1dvh');
      window.addEventListener('keyboardWillShow', handleKeyboardWillShow);
      window.addEventListener('keyboardWillHide', handleKeyboardWillHide);
      window.addEventListener('resize', syncNativeViewport);
      window.visualViewport?.addEventListener('resize', syncNativeViewport);
      document.addEventListener('visibilitychange', handleVisibilityChange);

      onCleanup(() => {
        activeElementPolling.stop();
        window.removeEventListener('keyboardWillShow', handleKeyboardWillShow);
        window.removeEventListener('keyboardWillHide', handleKeyboardWillHide);
        window.removeEventListener('resize', syncNativeViewport);
        window.visualViewport?.removeEventListener(
          'resize',
          syncNativeViewport
        );
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange
        );
      });
    });
  } else if (isMobileWeb() || isIOS || isCoarsePointerWeb()) {
    // iOS Safari and Android Chrome (interactive-widget=resizes-visual leaves
    // the layout viewport full height under the keyboard) both report the
    // keyboard only through the visual viewport.
    useWebVirtualKeyboard({ squishDvh: isIOS });
  }
}

/** Longer than a keyboard's closing animation. */
const RESTING_GAP_SETTLE_MS = 600;

/**
 * The phone website, any OS (iOS Safari, Android Chrome): the browser overlays
 * the keyboard on the layout, and only `visualViewport` shrinks. Publish the
 * covered part as `--virtual-keyboard-height` and the virtualKeyboard signals,
 * so bottom sheets (`MobileDrawer`), the float regions and everything gated on
 * `virtualKeyboardVisible()` ride above it, as on ChatGPT's and Claude's phone
 * sites.
 *
 * iOS also squishes `--dvh` to the visible height (the app frame shrinks with
 * the keyboard) and scrolls the page back to the top once the keyboard opens.
 * Its show signal is a shrink after an editable focus; focusout is the reset.
 */
function useWebVirtualKeyboard(options: { squishDvh: boolean }) {
  let viewportHeightBeforeFocus: number | undefined;
  let deferredResetTimeoutId: number | undefined;
  // An installed iOS app reports a visual viewport a status bar short of the
  // page with no keyboard up, though that strip stays on screen. Learned at
  // rest for each orientation and shared, it is added back so the keyboard
  // alone moves the frame and the floating composer.
  let restingGaps: RestingGaps = {};
  const noteRestingGap = (settled = false) => {
    const orientation = viewportOrientation(
      window.innerWidth,
      window.innerHeight
    );
    restingGaps = learnRestingGap(
      restingGaps,
      orientation,
      layoutKeyboardInset(),
      {
        editing: isEditableInput(document.activeElement) === true,
        keyboardVisible: virtualKeyboardVisible(),
        settled,
      }
    );
    setRestingKeyboardGap(restingGapFor(restingGaps, orientation));
  };
  // After a keyboard closes, an installed iOS app keeps reporting `dvh` a
  // status bar short, so the app frame ended early and left a bare block under
  // the composer (Eric's iPhone, 2026-12-21). While that gap is known, size
  // the frame to the page itself.
  const syncRestingHeight = () => {
    const gap = restingKeyboardGap();
    if (!options.squishDvh || virtualKeyboardVisible()) return;
    document.documentElement.style.setProperty(
      '--dvh',
      gap > 0 ? `${(window.innerHeight * 0.01).toFixed(4)}px` : '1dvh'
    );
  };
  createEffect(syncRestingHeight);
  // Read again once the viewport and focus have been still for a moment.
  let settleTimeoutId: number | undefined;
  const noteWhenSettled = () => {
    window.clearTimeout(settleTimeoutId);
    settleTimeoutId = window.setTimeout(
      () => noteRestingGap(true),
      RESTING_GAP_SETTLE_MS
    );
  };
  const restingGap = () => restingKeyboardGap();

  const syncViewportHeight = () => {
    if (!options.squishDvh) return;
    const vh = (getViewportHeight() + restingGap()) * 0.01;
    document.documentElement.style.setProperty('--dvh', `${vh}px`);
  };

  const publishInset = (measured: number) => {
    const inset = Math.max(0, measured - restingGap());
    document.documentElement.style.setProperty(
      '--virtual-keyboard-height',
      `${inset}px`
    );
    setVirtualKeyboardHeight(inset);
  };

  const clearDeferredReset = () => {
    if (deferredResetTimeoutId === undefined) return;

    window.clearTimeout(deferredResetTimeoutId);
    deferredResetTimeoutId = undefined;
  };

  let activeElementPolling: ReturnType<typeof createActiveElementPolling>;

  function resetWebVirtualKeyboardState() {
    clearDeferredReset();
    viewportHeightBeforeFocus = undefined;
    activeElementPolling.stop();
    resetVirtualKeyboardState();
  }

  activeElementPolling = createActiveElementPolling(
    resetWebVirtualKeyboardState
  );

  const deferReset = () => {
    clearDeferredReset();
    deferredResetTimeoutId = window.setTimeout(() => {
      deferredResetTimeoutId = undefined;
      if (!isEditableInput(document.activeElement)) {
        resetWebVirtualKeyboardState();
      }
    });
  };

  const handleViewportChange = () => {
    noteRestingGap();
    noteWhenSettled();
    const inset = layoutKeyboardInset();
    const editable = isEditableInput(document.activeElement);

    if (virtualKeyboardVisible()) {
      // Android's Back (and the keyboard's own hide key) drops the keyboard
      // but keeps the field focused: the inset collapsing is the only signal.
      if (!options.squishDvh && inset <= KEYBOARD_MIN_INSET) {
        resetWebVirtualKeyboardState();
        return;
      }
      syncViewportHeight();
      publishInset(inset);
      activeElementPolling.start();
      return;
    }

    if (!editable) {
      syncRestingHeight();
      return;
    }

    const shrankSinceFocus =
      options.squishDvh &&
      viewportHeightBeforeFocus !== undefined &&
      getViewportHeight() < viewportHeightBeforeFocus;
    if (inset <= KEYBOARD_MIN_INSET && !shrankSinceFocus) return;

    activeElementPolling.start();
    syncViewportHeight();
    if (options.squishDvh) {
      setTimeout(() => {
        window.scrollTo(0, 0);
      });
    }
    publishInset(inset);
    setVirtualKeyboardVisible(true);
  };

  const handleFocusIn = (e: FocusEvent) => {
    if (!(e.target instanceof Element) || !isEditableInput(e.target)) return;

    clearDeferredReset();
    viewportHeightBeforeFocus = getViewportHeight();
    // Moving between fields keeps the keyboard up; a field focused while it
    // is already up (Android) shows no further resize.
    handleViewportChange();
  };

  const handleFocusOut = (e: FocusEvent) => {
    noteWhenSettled();
    if (!(e.target instanceof Element) || !isEditableInput(e.target)) return;

    if (!e.relatedTarget) {
      deferReset();
      return;
    }

    if (
      e.relatedTarget instanceof Element &&
      !isEditableInput(e.relatedTarget)
    ) {
      resetWebVirtualKeyboardState();
    }
  };

  onMount(() => {
    document.documentElement.style.setProperty(
      '--virtual-keyboard-height',
      '0px'
    );
    document.documentElement.style.setProperty('--dvh', '1dvh');
    noteRestingGap();
    window.visualViewport?.addEventListener('resize', handleViewportChange);
    window.visualViewport?.addEventListener('scroll', handleViewportChange);
    document.addEventListener('focusin', handleFocusIn, { capture: true });
    document.addEventListener('focusout', handleFocusOut, { capture: true });
    document.addEventListener('visibilitychange', noteWhenSettled);

    onCleanup(() => {
      window.clearTimeout(settleTimeoutId);
      document.removeEventListener('visibilitychange', noteWhenSettled);
      clearDeferredReset();
      activeElementPolling.stop();
      window.visualViewport?.removeEventListener(
        'resize',
        handleViewportChange
      );
      window.visualViewport?.removeEventListener(
        'scroll',
        handleViewportChange
      );
      document.removeEventListener('focusin', handleFocusIn, {
        capture: true,
      });
      document.removeEventListener('focusout', handleFocusOut, {
        capture: true,
      });
    });
  });
}
