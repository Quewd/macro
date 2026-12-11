/** An open dialog other than a drawer's own content. */
const OTHER_DIALOG =
  '[role="dialog"]:not([data-corvu-drawer-content]), [role="alertdialog"]';

/**
 * A Kobalte menu, select, or popover opened inside a drawer portals to
 * `document.body` and, while modal, sets `pointer-events: none` there. A
 * pointer aimed at the menu's backdrop therefore lands on `<html>`, which
 * corvu reads as a pointer outside the drawer — so dismissing the menu would
 * tear down the whole drawer with it. Leave those to the menu's own layer;
 * the next pointer, with no menu open, reaches the overlay and closes the
 * drawer as usual.
 */
export function dismissesDrawer(event: PointerEvent) {
  if (event.target === document.documentElement) return false;
  // A dialog opened from inside a drawer (the Assets import sheet) portals
  // beside it. A tap inside that dialog belongs to it: closing the drawer
  // would unmount the dialog and swallow the tap before its click.
  if (
    event.target instanceof Element &&
    event.target.isConnected &&
    event.target.closest(OTHER_DIALOG)
  ) {
    return false;
  }
  // A nested picker can remove its selected option during pointerup, before
  // Corvu checks containment. The original event path still identifies the
  // drawer that contained the tap; selecting an option must not dismiss it.
  if (event.target instanceof Node && !event.target.isConnected) {
    return !event
      .composedPath()
      .some(
        (node) =>
          node instanceof HTMLElement &&
          node.hasAttribute('data-corvu-drawer-content')
      );
  }
  return true;
}
