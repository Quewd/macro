import { makeEventListener } from '@solid-primitives/event-listener';
import type { Accessor } from 'solid-js';
import { type Action, keyAction } from '../core/controls';

/** Typing, and open menus and dialogs, always keep the keyboard. */
const KEEPS_KEYS =
  'input:not([type="checkbox"], [type="range"]), textarea, [contenteditable=""], [contenteditable="true"], [role="listbox"], [role="menu"], [role="dialog"]';
/** Controls worked with the arrows, once someone tabbed to them. */
const USES_ARROWS =
  '[role="slider"], [type="range"], [aria-haspopup="listbox"]';

function keepsKey(target: Element, key: string, tabbed: boolean): boolean {
  if (target.closest(KEEPS_KEYS)) return true;
  // A control that was only clicked keeps the focus, but the next key is
  // meant for the prompter: a foot pedal must not move the speed slider.
  return tabbed && (key === ' ' || target.matches(USES_ARROWS));
}

/**
 * Runs the prompter from the keyboard, and from pedals that type keys, while
 * nothing else on the page needs the key.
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
      if (target !== document.body && !page()?.contains(target)) return;
      if (target !== document.body && keepsKey(target, event.key, tabbed))
        return;
      const action = keyAction(event);
      if (!action && !(event.key === 'Escape' && leave())) return;
      event.preventDefault();
      event.stopPropagation();
      if (action) act(action);
    },
    { capture: true }
  );
}
