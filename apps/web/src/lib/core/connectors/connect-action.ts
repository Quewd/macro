import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { connectConnector } from '@queries/connectors';
import { type Accessor, createSignal } from 'solid-js';
import { useConnectProgress } from './connect-progress';

/**
 * Connecting one app or server, with the busy state and failure toast every
 * surface wants. Success needs no toast of its own on surfaces that re-render
 * the row as connected, so callers opt in via `onConnected`.
 */
export function createConnectAction(options: {
  /** The connector key: `app/{slug}`, or a key the server gave. */
  key: Accessor<string>;
  /** What to call it in messages. */
  name: Accessor<string>;
  /** An account the viewer manages to connect it for; see `connectConnector`. */
  account?: Accessor<string>;
  onConnected?: () => void;
  /** Where an embedded connect dialog mounts; see `connectConnector`. */
  container?: Accessor<HTMLElement | undefined>;
}) {
  const [busy, setBusy] = createSignal(false);
  const progress = useConnectProgress();

  const connect = async () => {
    if (busy()) return;
    const name = options.name();
    setBusy(true);
    const key = options.key();
    try {
      const outcome = await connectConnector({
        key: options.key(),
        account: options.account?.(),
        container: options.container?.(),
        // The banner is for a sign-in the user has to finish elsewhere; a
        // server that needs none connects without one.
        onSignInOpened: () =>
          progress?.begin({
            key,
            name,
            // Opens the provider's sign-in again; the first attempt keeps polling.
            reopen: () =>
              fireAndForget(
                connectConnector({ key, account: options.account?.() }),
                'connect-reopen'
              ),
          }),
      });
      if (outcome === 'connected') options.onConnected?.();
    } catch {
      toast.failure(`Couldn’t connect ${name}`);
    } finally {
      progress?.end(key);
      setBusy(false);
    }
  };

  return { connect, busy };
}
