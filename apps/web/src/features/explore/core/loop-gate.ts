/**
 * The first screen of Explore shows posters, and the loops are 4K files of
 * 10 to 25 MB each. Started at once they take the whole connection and the
 * posters, 200 KB each, arrive behind 100 MB of video (about 1.2 s each).
 * Loops therefore start only once the posters have had the connection to
 * themselves for a moment. The gate opens a fixed time after the first tile
 * asks, and stays open for the rest of the visit.
 */
export const POSTER_HEAD_START_MS = 1500;

let opensAt: number | undefined;

/** Run `start` once the posters have had their head start (now, if they have). */
export function afterPosters(
  start: () => void,
  now: () => number = () => performance.now()
): () => void {
  opensAt ??= now() + POSTER_HEAD_START_MS;
  const wait = opensAt - now();
  if (wait <= 0) {
    start();
    return () => undefined;
  }
  const timer = setTimeout(start, wait);
  return () => clearTimeout(timer);
}

/** Tests only: forget that the gate was ever opened. */
export function resetLoopGate(): void {
  opensAt = undefined;
}
