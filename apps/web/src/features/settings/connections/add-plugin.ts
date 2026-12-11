import { toast } from '@core/component/Toast/Toast';
import { reserveOauthPopup } from '@core/pipedream/oauth-popup';
import {
  connectConnector,
  useAddConnectorServerMutation,
} from '@queries/connectors';

/** Words for the entry point, shared by every surface that offers it. */
export const ADD_PLUGIN_LABEL = 'Add plugin (MCP)';
export const ADD_PLUGIN_DESCRIPTION = 'Add any plugin (MCP) by URL';

/** A name for a server from its URL, when none is typed: its host. */
export function pluginNameFromUrl(url: string): string {
  try {
    return new URL(url).host.replace(/^(mcp|api)\./, '');
  } catch {
    return '';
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
  const add = async (plugin: { name: string; url: string }) => {
    if (mutation.isPending) return false;
    // Safari opens a sign-in tab only inside the click, and adding the server
    // comes first: reserve the tab now (it must not reach this tab), and hand
    // it on; connectConnector closes it when no sign-in is needed.
    const popup = reserveOauthPopup({ keepOpener: false });
    let key: string;
    try {
      key = (await mutation.mutateAsync(plugin)).key;
    } catch {
      popup?.close();
      toast.failure(`Couldn’t add ${plugin.name}`);
      return false;
    }
    // The sign-in runs on (it waits for the page to finish); the row shows
    // the result. Resolve now so the caller can close its dialog.
    connectConnector({ key, popup }).catch(() =>
      toast.failure(`Couldn’t sign in to ${plugin.name}`)
    );
    return true;
  };
  return { add, pending: () => mutation.isPending };
}
