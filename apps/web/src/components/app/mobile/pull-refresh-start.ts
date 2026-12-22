import type { QueryClient, QueryKey } from '@tanstack/solid-query';

/**
 * Whether a downward drag may become a pull-to-refresh on `container`. Only
 * from the very top: the container and every list scrolling inside it must be
 * at their top, so a page body that wraps its own scrolling list (or a
 * scrolled-up thread) keeps the drag as a normal scroll, wherever on the page
 * the finger lands, the list itself or a toolbar beside it.
 */
export function pullCanStart(container: HTMLElement): boolean {
  if (container.scrollTop > 0) return false;
  for (const el of container.querySelectorAll('*')) {
    if (el.scrollTop > 0) return false;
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
