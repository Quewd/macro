import type { QueryClient, QueryKey } from '@tanstack/solid-query';

/**
 * Whether a downward drag that began on `target` may become a pull-to-refresh
 * on `container`. Only from the very top: the container and every element
 * between the touch and the container must be scrolled to their top, so a
 * page body that wraps its own scrolling list (or a scrolled-up thread) keeps
 * the drag as a normal scroll.
 */
export function pullCanStart(
  target: EventTarget | null,
  container: HTMLElement
): boolean {
  if (container.scrollTop > 0) return false;
  let node = target instanceof Element ? target : null;
  while (node && node !== container) {
    if (!container.contains(node)) return true;
    if (node.scrollTop > 0) return false;
    node = node.parentElement;
  }
  return true;
}

/**
 * A page's pull-to-refresh over TanStack queries: refetch them from the
 * server, keeping the data on screen until the answer lands. Rejects when a
 * refetch failed so the pull can say it couldn't refresh.
 */
export async function refetchQueries(
  client: QueryClient,
  keys: readonly QueryKey[],
  refetchType: 'active' | 'all' = 'active'
): Promise<void> {
  await Promise.all(
    keys.map((queryKey) =>
      client.invalidateQueries(
        { queryKey, refetchType },
        { throwOnError: true }
      )
    )
  );
}
