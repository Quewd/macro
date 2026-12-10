export type Box = { left: number; top: number; width: number; height: number };

/**
 * Where to put an absolutely positioned canvas inside `host` so it covers `pane`: the
 * full scrolling area around a narrow centred column, not just the column.
 */
export function fitToPane(pane: Box, host: Box): Box {
  return {
    left: Math.round(pane.left - host.left),
    top: Math.round(pane.top - host.top),
    width: Math.max(0, Math.round(pane.width)),
    height: Math.max(0, Math.round(pane.height)),
  };
}

/** The nearest ancestor that scrolls (the pane the Home column lives in), or the parent. */
export function findPane(from: HTMLElement): HTMLElement {
  for (let el = from.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if (overflowY === 'auto' || overflowY === 'scroll') return el;
  }
  return from.parentElement ?? from;
}
