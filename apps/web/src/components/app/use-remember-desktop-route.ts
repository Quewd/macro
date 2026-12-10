import { useUserId } from '@core/context/user';
import { isDesktopPlatform } from '@core/util/platform';
import { useLocation } from '@solidjs/router';
import { createEffect, on } from 'solid-js';
import { saveDesktopRoute } from './desktop-last-route';

/** Saves where the person is, so the desktop app reopens there. */
export function useRememberDesktopRoute(): void {
  if (!isDesktopPlatform()) return;
  const location = useLocation();
  const userId = useUserId();
  createEffect(
    on(
      () =>
        [
          userId(),
          `${location.pathname}${location.search}${location.hash}`,
        ] as const,
      ([id, href]) => {
        if (id) saveDesktopRoute(id, href);
      }
    )
  );
}
