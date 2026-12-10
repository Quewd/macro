import { t } from '@app/lib/i18n';
import WifiHighIcon from '@phosphor/wifi-high.svg';
import WifiSlashIcon from '@phosphor/wifi-slash.svg';
import { cn } from '@ui';
import { type Accessor, createSignal, onCleanup, Show } from 'solid-js';

/** How long "Back online" stays up after the connection returns. */
export const BACK_ONLINE_MS = 2000;

export type ConnectionState = 'online' | 'offline' | 'back-online';

function browserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/**
 * The connection as the bar shows it: `offline` while the browser reports no
 * network, then `back-online` for {@link BACK_ONLINE_MS}, then `online`.
 * Reads `navigator.onLine` at creation and follows the window's `online` and
 * `offline` events. Call inside a reactive owner; listeners and the timer are
 * released with it.
 */
export function createConnectionState(): Accessor<ConnectionState> {
  const [state, setState] = createSignal<ConnectionState>(
    browserOnline() ? 'online' : 'offline'
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const onOffline = () => {
    clearTimer();
    setState('offline');
  };
  const onOnline = () => {
    clearTimer();
    // Only a return from offline is news; a stray `online` is not.
    if (state() !== 'offline') return;
    setState('back-online');
    timer = setTimeout(() => {
      timer = undefined;
      setState('online');
    }, BACK_ONLINE_MS);
  };

  window.addEventListener('offline', onOffline);
  window.addEventListener('online', onOnline);
  onCleanup(() => {
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('online', onOnline);
    clearTimer();
  });

  return state;
}

/**
 * A slim full-width bar under the title bar while the app has no network
 * ("You're offline…"), and briefly "Back online" when it returns. It sits in
 * the page flow, so it pushes the app down rather than covering its controls.
 */
export function ConnectionBanner() {
  const state = createConnectionState();
  const offline = () => state() === 'offline';

  return (
    <Show when={state() !== 'online'}>
      <div
        role="status"
        aria-live="polite"
        data-connection-banner={state()}
        class={cn(
          'flex min-h-7 w-full shrink-0 items-center justify-center gap-1.5 border-b px-4 text-xs font-medium touch:pt-(--safe-top,0px)',
          offline()
            ? 'border-alert/20 bg-alert-bg text-alert-ink'
            : 'border-success/20 bg-success-bg text-success-ink'
        )}
      >
        <Show
          when={offline()}
          fallback={<WifiHighIcon class="size-3.5 shrink-0" aria-hidden />}
        >
          <WifiSlashIcon class="size-3.5 shrink-0" aria-hidden />
        </Show>
        <span class="min-w-0 truncate">
          {offline()
            ? t('nav.connectionOffline')
            : t('nav.connectionBackOnline')}
        </span>
      </div>
    </Show>
  );
}
