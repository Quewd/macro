/**
 * Phone navigation closes once a row in it is picked, the way a chat app's
 * drawer does. A pick is a press on a row that then becomes current (now,
 * or once navigation settles), or a press on the row that already is.
 *
 * Contract: a list marks its current row with `aria-current="page"` (on the
 * row or on the row's main control). `ViewSidebar.Item`, Agents rows and
 * Channels rows do; a list that uses another value is not watched.
 *
 * Only the pressed row counts, so rows that remount (virtualized rails,
 * search, collapsing sections) never close the drawer, nor do filters,
 * search fields or a row's own menu. A touch that turns into a scroll picks
 * nothing. `enabled` limits it to phone widths. Returns a disposer.
 */
const CURRENT = '[aria-current="page"]';
const ROW =
  '[data-view-sidebar-item], [role="treeitem"], [role="option"], a[href]';
const CONTROL =
  'button, a[href], input, textarea, select, [contenteditable], [role="button"], [role="link"], [role="treeitem"], [role="option"], [role="menuitem"]';
/** How long after a press its row becoming current still counts. */
const PICK_WINDOW_MS = 1500;
/** Movement past this many pixels makes a press a scroll. */
const SLOP_PX = 8;

/** Phone widths: below Tailwind's `sm`. */
export const isPhoneWidth = () => window.innerWidth < 640;

export function closeOnPick(
  container: HTMLElement,
  close: () => void,
  enabled: () => boolean = isPhoneWidth
) {
  let pressed:
    | { row: Element; until: number; x: number; y: number }
    | undefined;

  const isCurrent = (row: Element) =>
    row.matches(CURRENT) || row.querySelector(CURRENT) !== null;
  /** The row a press is on, unless it is on a control of its own (a menu). */
  const rowOf = (target: EventTarget | null) => {
    if (!(target instanceof Element) || !container.contains(target)) return;
    const row = target.closest(ROW);
    if (!row || !container.contains(row)) return;
    const control = target.closest(CONTROL);
    const ownControl =
      control &&
      control !== row &&
      row.contains(control) &&
      !control.matches(CURRENT)
        ? control
        : undefined;
    // A row's main control (it carries aria-current, or it fills the row)
    // is the row; any other control inside it is the row's own action.
    if (ownControl && ownControl.hasAttribute('aria-haspopup')) return;
    if (ownControl && !isMainControl(row, ownControl)) return;
    return row;
  };
  const picked = () => {
    pressed = undefined;
    if (enabled()) close();
  };
  const press = (event: Event, x = 0, y = 0) => {
    const row = rowOf(event.target);
    pressed = row
      ? { row, until: Date.now() + PICK_WINDOW_MS, x, y }
      : undefined;
  };
  const onPointerDown = (event: PointerEvent) =>
    press(event, event.clientX, event.clientY);
  const onPointerMove = (event: PointerEvent) => {
    if (
      pressed &&
      Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > SLOP_PX
    )
      pressed = undefined;
  };
  const cancel = () => {
    pressed = undefined;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') press(event);
    else if (!rowOf(event.target)) pressed = undefined;
  };
  const onClickCapture = (event: MouseEvent) => {
    // Keyboard and assistive clicks arrive without a pointerdown.
    if (!pressed) press(event);
  };
  const onClick = (event: MouseEvent) => {
    if (!pressed || Date.now() > pressed.until) return;
    if (rowOf(event.target) === pressed.row && isCurrent(pressed.row)) picked();
  };
  const observer = new MutationObserver(() => {
    if (!pressed || Date.now() > pressed.until) return;
    if (pressed.row.isConnected && isCurrent(pressed.row)) picked();
  });
  observer.observe(container, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-current'],
  });
  const listeners: [string, EventListener, boolean][] = [
    ['pointerdown', onPointerDown as EventListener, true],
    ['pointermove', onPointerMove as EventListener, true],
    ['pointercancel', cancel, true],
    ['scroll', cancel, true],
    ['keydown', onKeyDown as EventListener, true],
    ['click', onClickCapture as EventListener, true],
    ['click', onClick as EventListener, false],
  ];
  for (const [type, listener, capture] of listeners)
    container.addEventListener(type, listener, capture);
  return () => {
    observer.disconnect();
    for (const [type, listener, capture] of listeners)
      container.removeEventListener(type, listener, capture);
  };
}

/** The control that opens the row: the first control in it. */
function isMainControl(row: Element, control: Element) {
  return row.querySelector(CONTROL) === control;
}
