import { toast } from '@core/component/Toast/Toast';
import { reserveOauthPopup } from '@core/pipedream/oauth-popup';
import {
  connectConnector,
  readConnectors,
  useAddConnectorServerMutation,
} from '@queries/connectors';
import { createSignal } from 'solid-js';

/** Words for the entry point, shared by every surface that offers it. */
export const ADD_PLUGIN_DESCRIPTION = 'Add any plugin (MCP) by URL';

/**
 * A readable name for a server from its URL, when none is typed: its
 * host's main word, capitalised (`https://mcp.deepwiki.com/mcp` → Deepwiki).
 */
export function pluginNameFromUrl(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return '';
  }
  const labels = host.split('.').filter((label) => label !== '');
  const main =
    labels.length > 1
      ? (labels.filter((label) => !/^(mcp|api|www)$/.test(label)).at(-2) ??
        labels[0])
      : labels[0];
  if (!main) return '';
  return /^\d+$/.test(main) ? host : main[0].toUpperCase() + main.slice(1);
}

/** Whether `key`'s server counts as connected without a sign-in. */
async function usableWithoutSignIn(key: string): Promise<boolean> {
  try {
    const connectors = await readConnectors();
    return connectors.some(
      (connector) => connector.key === key && connector.status === 'connected'
    );
  } catch {
    return false;
  }
}

/**
 * Add a plugin (a remote MCP server) by URL, then start its sign-in at once:
 * servers that need an account open their own sign-in page; those that need
 * none are connected when added. Resolves once it is added: true, or false
 * after a failure toast.
 */
export function useAddPlugin() {
  const mutation = useAddConnectorServerMutation();
  // The address being added, so only its own row shows it working.
  const [adding, setAdding] = createSignal<string>();
  const add = async (plugin: {
    name: string;
    url: string;
    /** A key the server takes instead of a sign-in. */
    apiKey?: string;
    /** The header the key goes in, when the server does not take a bearer. */
    apiKeyHeader?: string;
  }) => {
    if (adding() !== undefined) return false;
    // Safari opens a sign-in tab only inside the click, and adding the server
    // comes first: reserve the tab now (it must not reach this tab), and hand
    // it on; connectConnector closes it when no sign-in is needed.
    const popup = reserveOauthPopup({ keepOpener: false });
    setAdding(plugin.url);
    let key: string;
    try {
      key = (await mutation.mutateAsync(plugin)).key;
    } catch {
      popup?.close();
      toast.failure(
        plugin.apiKey
          ? `Couldn’t add ${plugin.name}. Check the API key and header name; the server may have refused the key.`
          : `Couldn’t add ${plugin.name}`
      );
      return false;
    } finally {
      setAdding(undefined);
    }
    // A key stands in for the sign-in: nothing more to open.
    if (plugin.apiKey) {
      popup?.close();
      return true;
    }
    // The sign-in runs on (it waits for the page to finish); the row shows
    // the result. A server with no sign-in at all is connected at once.
    connectConnector({ key, popup }).catch(async () => {
      if (!(await usableWithoutSignIn(key)))
        toast.failure(`Couldn’t sign in to ${plugin.name}`);
    });
    return true;
  };
  return {
    add,
    pending: (url?: string) =>
      url === undefined ? adding() !== undefined : adding() === url,
  };
}
