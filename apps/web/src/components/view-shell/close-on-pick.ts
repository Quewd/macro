/**
 * Phone navigation closes once something in it is picked, the way a chat
 * app's drawer does: a press inside `container` that makes a row current
 * (now, or once navigation settles), or a press on the row that already is.
 * Filters, menus and row actions are not rows and leave it open; selection
 * nobody pressed for (data loading, another split) leaves it open too.
 * Returns a disposer.
 */
const CURRENT = '[aria-current="page"]';
/** How long after a press a new current row still counts as its result. */
const PICK_WINDOW_MS = 1500;

export function closeOnPick(container: HTMLElement, close: () => void) {
  let armedUntil = 0;
  let before: Element | null = null;
  const inside = (target: EventTarget | null): target is Element =>
    target instanceof Element && container.contains(target);

  const arm = (event: Event) => {
    if (!inside(event.target)) return;
    if (Date.now() > armedUntil) before = container.querySelector(CURRENT);
    armedUntil = Date.now() + PICK_WINDOW_MS;
  };
  const picked = () => {
    armedUntil = 0;
    close();
  };
  const onClick = (event: MouseEvent) => {
    if (!inside(event.target) || Date.now() > armedUntil) return;
    const control = event.target.closest('button, a[href], [role="link"]');
    if (control?.matches(CURRENT)) picked();
  };
  const observer = new MutationObserver(() => {
    if (Date.now() > armedUntil) return;
    const now = container.querySelector(CURRENT);
    if (now && now !== before) picked();
  });
  observer.observe(container, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-current'],
  });
  container.addEventListener('pointerdown', arm, true);
  container.addEventListener('mousedown', arm, true);
  container.addEventListener('keydown', arm, true);
  container.addEventListener('click', arm, true);
  container.addEventListener('click', onClick);
  return () => {
    observer.disconnect();
    container.removeEventListener('pointerdown', arm, true);
    container.removeEventListener('mousedown', arm, true);
    container.removeEventListener('keydown', arm, true);
    container.removeEventListener('click', arm, true);
    container.removeEventListener('click', onClick);
  };
}
