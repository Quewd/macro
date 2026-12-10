import { createSignal } from 'solid-js';

/**
 * The phone website's menu: one per app, like the create menu, so the top bar
 * of any pane opens the same menu. The page on screen can put its own list
 * (Home's feed, a view's navigation) under the menu's sections, into `slot`.
 */
const [open, setOpen] = createSignal(false);
const [slot, setSlot] = createSignal<HTMLElement>();

export const MobileWebMenuState = {
  open,
  setOpen,
  /** Where the page's own list goes while the menu is open. */
  slot,
  setSlot,
};
