/**
 * What the panel is leaving stays on screen until the next page's own content
 * is there, so switching pages never shows an empty panel or a placeholder.
 */
export type PanelHandoverOptions = {
  /** Where the open page puts its content. */
  slot: HTMLElement;
  /** Holds what left the slot, over it. */
  layer: HTMLElement;
  /** Whether an element shows something worth holding or handing over to. */
  hasContent: (element: HTMLElement) => boolean;
  /** Frames the new content must stay unchanged before it shows. */
  settleFrames: number;
  /** The longest the old content stays when the new one never gets ready. */
  maxMs: number;
  fadeMs: number;
};

type Hold = {
  node: HTMLElement;
  frame: number;
  since: number;
  still: number;
  watcher: MutationObserver;
};

/** Starts handing over between pages; returns its stop. */
export function createPanelHandover(options: PanelHandoverOptions): () => void {
  const { slot, layer } = options;
  // A detached element forgets its scroll, so each one's is noted as it moves.
  const scrolls = new Map<Element, { top: number; left: number }>();
  let hold: Hold | undefined;
  let fade: Animation | undefined;

  const onScroll = (event: Event) => {
    const element = event.target;
    if (!(element instanceof Element)) return;
    scrolls.set(element, { top: element.scrollTop, left: element.scrollLeft });
  };

  const clearFade = () => {
    fade?.cancel();
    fade = undefined;
  };

  const endHold = () => {
    if (!hold) return undefined;
    const { node } = hold;
    cancelAnimationFrame(hold.frame);
    hold.watcher.disconnect();
    hold = undefined;
    delete layer.dataset.holding;
    return node;
  };

  const release = () => {
    const node = endHold();
    if (!node) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (options.fadeMs === 0 || still) {
      node.remove();
      return;
    }
    fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: options.fadeMs,
      easing: 'ease-out',
    });
    fade.onfinish = () => {
      node.remove();
      fade = undefined;
    };
  };

  const tick = () => {
    if (!hold) return;
    const ready = options.hasContent(slot);
    hold.still = ready ? hold.still + 1 : 0;
    const late = performance.now() - hold.since > options.maxMs;
    if (late || (ready && hold.still > options.settleFrames)) {
      release();
      return;
    }
    hold.frame = requestAnimationFrame(tick);
  };

  const start = (node: HTMLElement) => {
    clearFade();
    // Two elements must not share an id; a drawing keeps its own references.
    for (const element of node.querySelectorAll('[id]')) {
      if (!element.closest('svg')) element.removeAttribute('id');
    }
    node.inert = true;
    node.setAttribute('aria-hidden', 'true');
    layer.replaceChildren(node);
    layer.dataset.holding = '';
    for (const [element, { top, left }] of scrolls) {
      if (!node.contains(element)) continue;
      element.scrollTop = top;
      element.scrollLeft = left;
    }
    const watcher = new MutationObserver(() => {
      if (!hold) return;
      hold.still = 0;
      // Before the next paint, so the old and the new never show together.
      if (options.settleFrames === 0 && options.hasContent(slot)) release();
    });
    watcher.observe(slot, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    hold = {
      node,
      since: performance.now(),
      still: 0,
      watcher,
      frame: requestAnimationFrame(tick),
    };
  };

  // Runs before the browser paints the emptied slot.
  const changes = new MutationObserver((records) => {
    const left = records
      .flatMap((record) => [...record.removedNodes])
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement &&
          !node.isConnected &&
          options.hasContent(node)
      );
    // A page that left before it was ready keeps the one before it.
    const replaced = options.settleFrames === 0 && options.hasContent(slot);
    if (hold && records.some((record) => record.removedNodes.length > 0))
      hold.since = performance.now();
    if (left && !hold && !replaced) start(left);
    for (const element of scrolls.keys()) {
      if (!element.isConnected) scrolls.delete(element);
    }
  });
  changes.observe(slot, { childList: true });
  slot.addEventListener('scroll', onScroll, { capture: true, passive: true });

  return () => {
    changes.disconnect();
    slot.removeEventListener('scroll', onScroll, { capture: true });
    endHold()?.remove();
    clearFade();
  };
}

/** Whether a page's navigation shows its own rows, not a placeholder. */
export function hasPanelRows(element: HTMLElement): boolean {
  return (
    element.textContent?.trim() !== '' &&
    !element.querySelector('.skeleton-shimmer')
  );
}

/** Whether a page's header controls are there. */
export function hasPanelControls(element: HTMLElement): boolean {
  return element.querySelector('button') !== null;
}
