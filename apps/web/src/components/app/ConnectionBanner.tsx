import { createBrowserOfflineSignal } from '@core/util/connectivity';
import { deferredGate } from '@core/util/debounce';
import { state as socketState } from '@service-connection/websocket';
import { createMemo, Show } from 'solid-js';
import {
  CONNECTION_BANNER_DELAY_MS,
  connectionBannerText,
  connectionProblem,
} from './connection-banner';

/**
 * A small notice at the top of the window while Quewd cannot reach its server,
 * as desktop chat apps show; it goes away on its own once connected again.
 */
export function ConnectionBanner() {
  const offline = createBrowserOfflineSignal();
  // A memo, so a socket going from one closed state to another does not
  // restart the banner's delay.
  const problem = createMemo(() => connectionProblem(offline(), socketState()));
  const shown = deferredGate(
    () => problem() !== undefined,
    CONNECTION_BANNER_DELAY_MS
  );

  return (
    <Show when={shown() && problem()}>
      {(current) => (
        <div
          role="status"
          aria-live="polite"
          data-connection-banner={current()}
          class="pointer-events-none fixed top-2 left-1/2 z-float -translate-x-1/2 rounded-full border border-alert/20 bg-alert-bg px-3 py-1 text-xs text-alert-ink shadow-sm"
        >
          {connectionBannerText(current())}
        </div>
      )}
    </Show>
  );
}
