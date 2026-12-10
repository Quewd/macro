/**
 * @file A plugin to ensure the cursor is visible above the iOS virtual keyboard.
 * When the keyboard appears or the cursor moves into the safe zone near the
 * keyboard, this scrolls the cursor into view.
 */
import {
  virtualKeyboardHeight,
  virtualKeyboardVisible,
} from '@core/mobile/virtualKeyboard';
import { smoothScroll } from '@core/util/scrollBehavior';
import type { LexicalEditor } from 'lexical';
import type { Accessor } from 'solid-js';
import { createEffect, createRoot, on } from 'solid-js';
import { $getCaretRect } from '../../utils';

const CURSOR_PADDING = 50; // ~2 lines above keyboard

interface IosCursorScrollPluginOptions {
  scrollContainer: Accessor<HTMLElement | undefined>;
}

export function iosCursorScrollPlugin(options: IosCursorScrollPluginOptions) {
  return (editor: LexicalEditor) => {
    let disposeRoot!: () => void;

    const scrollCaretIntoView = () => {
      const scrollEl = options.scrollContainer();
      if (!scrollEl) return;

      editor.read(() => {
        const caretRect = $getCaretRect();
        if (!caretRect) return;

        const scrollRect = scrollEl.getBoundingClientRect();
        // Cap the safe zone at the keyboard's top. On the phone website the
        // visual viewport already ends there, and virtualKeyboardHeight() is
        // the layout bottom it covers (the same edge, so taking the smaller
        // never counts the keyboard twice). On native mobile the visual
        // viewport keeps its height and virtualKeyboardHeight() alone marks it.
        const visual = window.visualViewport;
        const viewportBottom = Math.min(
          visual ? visual.offsetTop + visual.height : window.innerHeight,
          window.innerHeight - virtualKeyboardHeight()
        );
        const safeZoneBottom =
          Math.min(scrollRect.bottom, viewportBottom) - CURSOR_PADDING;

        if (caretRect.bottom > safeZoneBottom) {
          const scrollAmount = caretRect.bottom - safeZoneBottom;
          // For some reason, setting this to 'instant' makes it scroll to the wrong location???
          scrollEl.scrollBy({ top: scrollAmount, behavior: smoothScroll() });
        }
      });
    };

    let rafId = 0;
    const removeUpdateListener = editor.registerUpdateListener(() => {
      if (!virtualKeyboardVisible()) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(scrollCaretIntoView);
    });

    createRoot((dispose) => {
      disposeRoot = dispose;

      createEffect(
        on(virtualKeyboardVisible, (visible) => {
          if (!visible) return;
          setTimeout(scrollCaretIntoView, 0);
        })
      );
    });

    return () => {
      cancelAnimationFrame(rafId);
      removeUpdateListener();
      disposeRoot();
    };
  };
}
