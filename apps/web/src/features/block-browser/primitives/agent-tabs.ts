import { globalSplitManager } from '@app/signal/splitLayout';
import { fireAndForget } from '@core/util/fireAndForget';
import { isTauri } from '@core/util/platform';
import { listen } from '@tauri-apps/api/event';
import { onCleanup } from 'solid-js';
import { safeWebUrl } from '../core/address';
import { BROWSER_COMPONENT_ID } from '../core/routes';

const AGENT_OPEN_EVENT = 'quewd-browser://agent-open';

type AgentOpen = { id: string; url: string };

/**
 * Shows a tab an agent opens (the desktop app's browser MCP tool
 * `browser_open`) in a new browser split, so the person watches it work
 * instead of the agent taking over the screen.
 */
export function installAgentBrowserTabs(): void {
  if (!isTauri()) return;
  const unlisten = listen<AgentOpen>(AGENT_OPEN_EVENT, (event) => {
    const url = safeWebUrl(event.payload.url);
    const manager = globalSplitManager();
    if (!url || !manager) return;
    manager.openWithSplit(
      {
        type: 'component',
        id: BROWSER_COMPONENT_ID,
        params: { url, tabId: event.payload.id },
      },
      { preferNewSplit: true, allowDuplicate: true, activate: false }
    );
  });
  onCleanup(() => fireAndForget(stopListening(unlisten), 'browser-agent'));
}

async function stopListening(unlisten: ReturnType<typeof listen>) {
  (await unlisten)();
}
