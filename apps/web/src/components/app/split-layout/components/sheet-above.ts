/**
 * A touch sheet (a corvu drawer, such as the composer's date picker) opened
 * from a popover dialog portals beside it, outside Kobalte's layers. A tap,
 * focus or Escape there belongs to the sheet, so the popover under it stays
 * open. Only a sheet opened after the popover (portaled later, so later in
 * the page) counts: a tap on a sheet underneath still dismisses.
 */
const SHEET = '[data-corvu-drawer-content]';

function opensAfter(dialog: Element, sheet: Element) {
  return (
    !dialog.contains(sheet) &&
    (dialog.compareDocumentPosition(sheet) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
      0
  );
}

/** Whether `target` is inside a sheet opened above `dialog`. */
export function inSheetAbove(
  dialog: Element | undefined,
  target: EventTarget | null
): boolean {
  if (!dialog || !(target instanceof Element)) return false;
  const sheet = target.closest(SHEET);
  return Boolean(sheet && opensAfter(dialog, sheet));
}

/** Whether any sheet is open above `dialog`. */
export function sheetAbove(dialog: Element | undefined): boolean {
  if (!dialog) return false;
  return [...document.querySelectorAll(SHEET)].some((sheet) =>
    opensAfter(dialog, sheet)
  );
}
