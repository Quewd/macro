/**
 * A page of Explore can show dozens of tiles at once, each a multi-MB 4K loop.
 * Playing them all streams 150+ MB in parallel and thrashes the video decoders,
 * so the page opens slowly and stutters. This budget keeps the tiles 4K but lets
 * only the most-visible few stream at a time; the rest hold their poster until a
 * slot frees. It is imperative DOM-playback coordination shared across sibling
 * tiles, not reactive app state, so it lives in a plain module.
 */

/** How many tile loops may stream at once. */
const MAX_CONCURRENT = 6;

/**
 * How long after the first tile asks to play the loops hold back. The posters
 * are what the page is waiting for; a 4K loop is tens of MB, and streaming them
 * first would take the connection from the posters, the open video, and
 * everything else the click needs.
 */
const FIRST_PAINT_HOLD_MS = 1500;

let gateOpen = false;
let gateTimer: ReturnType<typeof setTimeout> | undefined;

function armGate(): void {
  if (gateOpen || gateTimer !== undefined) return;
  gateTimer = setTimeout(() => {
    gateOpen = true;
    gateTimer = undefined;
    promote();
  }, FIRST_PAINT_HOLD_MS);
}

type Slot = {
  /** Visibility, 0..1; higher wins a contested slot. */
  ratio: number;
  start: () => void;
  stop: () => void;
};

const active = new Map<symbol, Slot>();
const waiting = new Map<symbol, Slot>();

function leastVisible(from: Map<symbol, Slot>): [symbol, Slot] | undefined {
  let pick: [symbol, Slot] | undefined;
  for (const entry of from) {
    if (!pick || entry[1].ratio < pick[1].ratio) pick = entry;
  }
  return pick;
}

function mostVisible(from: Map<symbol, Slot>): [symbol, Slot] | undefined {
  let pick: [symbol, Slot] | undefined;
  for (const entry of from) {
    if (!pick || entry[1].ratio > pick[1].ratio) pick = entry;
  }
  return pick;
}

/** Fill empty slots with the most-visible waiting tiles. */
function promote(): void {
  if (!gateOpen) return;
  while (active.size < MAX_CONCURRENT) {
    const next = mostVisible(waiting);
    if (!next) return;
    const [id, slot] = next;
    waiting.delete(id);
    active.set(id, slot);
    slot.start();
  }
}

/**
 * Ask to stream this tile. Granted immediately if a slot is free, or by evicting
 * a less-visible active tile; otherwise it waits (poster stays) until one frees.
 * Calling again updates the tile's visibility so contested slots re-sort.
 */
export function requestLoopSlot(id: symbol, slot: Slot): void {
  const current = active.get(id) ?? waiting.get(id);
  if (current) {
    current.ratio = slot.ratio;
    return;
  }
  if (!gateOpen) {
    waiting.set(id, slot);
    armGate();
    return;
  }
  if (active.size < MAX_CONCURRENT) {
    active.set(id, slot);
    slot.start();
    return;
  }
  const weakest = leastVisible(active);
  if (weakest && slot.ratio > weakest[1].ratio) {
    const [weakId, weakSlot] = weakest;
    weakSlot.stop();
    active.delete(weakId);
    waiting.set(weakId, weakSlot);
    active.set(id, slot);
    slot.start();
    return;
  }
  waiting.set(id, slot);
}

/** Give up this tile's slot (left the viewport or unmounted) and fill the gap. */
export function releaseLoopSlot(id: symbol): void {
  const wasActive = active.delete(id);
  waiting.delete(id);
  if (wasActive) promote();
}
