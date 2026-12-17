import { makeEventListener } from '@solid-primitives/event-listener';
import type { Accessor } from 'solid-js';
import { type Action, keyAction } from '../core/controls';

/** Typing, and open menus and dialogs, always keep the keyboard. */
const KEEPS_KEYS =
  'input:not([type="checkbox"], [type="range"], [type="color"]), textarea, [contenteditable=""], [contenteditable="true"], [role="listbox"], [role="menu"], [role="dialog"]';
/** Controls worked with the arrows, once someone tabbed to them. */
const USES_ARROWS =
  '[role="slider"], [type="range"], select, [aria-haspopup="listbox"]';

function keepsKey(target: Element, key: string, tabbed: boolean): boolean {
  if (target.closest(KEEPS_KEYS)) return true;
  // A control that was only clicked keeps the focus, but the next key is
  // meant for the prompter: a foot pedal must not move the speed slider.
  return tabbed && (key === ' ' || target.matches(USES_ARROWS));
}

/**
 * Runs the prompter from the keyboard, and from pedals that type keys, while
 * nothing else needs the key. The focus may be anywhere but in another pane:
 * a click on the sidebar must not turn a pedal off.
 */
export function createPrompterKeys(
  page: Accessor<HTMLElement | undefined>,
  act: (action: Action) => void,
  /** Escape; answers whether there was anything to leave. */
  leave: () => boolean
) {
  // Whether the focus got where it is with Tab. `:focus-visible` can't tell:
  // it also matches a slider that moved the focus to itself after a click.
  let tabbed = false;
  makeEventListener(window, 'pointerdown', () => (tabbed = false), {
    capture: true,
  });
  makeEventListener(
    window,
    'keydown',
    (event) => {
      if (event.key === 'Tab') tabbed = true;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || event.defaultPrevented) return;
      const pane = target.closest('[data-split-id]');
      if (pane && !pane.contains(page() ?? null)) return;
      const outside = target !== document.body && !page()?.contains(target);
      if (outside && tabbed) return;
      if (keepsKey(target, event.key, tabbed)) return;
      const action = keyAction(event);
      if (!action && !(event.key === 'Escape' && leave())) return;
      event.preventDefault();
      event.stopPropagation();
      if (action) act(action);
    },
    { capture: true }
  );
}
