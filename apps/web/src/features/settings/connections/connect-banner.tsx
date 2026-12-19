import { ConnectedAppIcon } from '@core/connectors/ConnectedAppIcon';
import { useConnectProgress } from '@core/connectors/connect-progress';
import XIcon from '@icon/system/regular/x.svg';
import { Button } from '@ui';
import { Show } from 'solid-js';
import { LogoTile } from './logo-tile';

/** The slug of an `app/{slug}` connector key, else nothing. */
function appSlugOf(key: string): string | undefined {
  return key.startsWith('app/') ? key.slice('app/'.length) : undefined;
}

/**
 * Slim banner for a connect in flight: the provider's own sign-in is open in
 * the browser, and this is the way back to it.
 */
export function ConnectBanner() {
  const progress = useConnectProgress();
  return (
    <Show when={progress?.pending()}>
      {(pending) => (
        <div
          role="status"
          class="mb-3 flex items-center gap-3 rounded-xl border border-ink/8 bg-ink/4 py-2 pl-2 pr-1.5"
        >
          <LogoTile name={pending().name} size="sm">
            <Show when={appSlugOf(pending().key)}>
              {(slug) => (
                <ConnectedAppIcon
                  appSlug={slug()}
                  monogramOf={pending().name}
                  class="size-4"
                />
              )}
            </Show>
          </LogoTile>
          <span class="min-w-0 flex-1 truncate text-sm text-ink">
            Finish connecting {pending().name} in your browser
          </span>
          <Button variant="secondary" size="sm" onClick={pending().reopen}>
            Open browser
          </Button>
          <Button
            variant="ghost"
            size="icon-md"
            aria-label="Dismiss"
            onClick={() => progress?.dismiss()}
          >
            <XIcon class="size-4" />
          </Button>
        </div>
      )}
    </Show>
  );
}
