import PlugsIcon from '@icon/system/regular/plugs.svg';
import { ConnectAction } from '../integration-ui';
import {
  ADD_PLUGIN_DESCRIPTION,
  ADD_PLUGIN_LABEL,
  type useAddPlugin,
} from './add-plugin';
import type { IntegrationItem } from './integrations-list';
import type { SuggestedPlugin } from './suggested-plugins';

/**
 * `item`'s row offered as a plugin: one click adds the vendor's MCP server
 * and opens its sign-in page. Stands in for a row whose own connection
 * Quewd cannot offer yet.
 */
export function pluginItem(
  item: IntegrationItem,
  plugin: SuggestedPlugin,
  adder: ReturnType<typeof useAddPlugin>
): IntegrationItem {
  return {
    id: item.id,
    name: item.name,
    kind: 'mcp',
    get icon() {
      return item.icon;
    },
    description: plugin.description,
    categories: item.categories,
    status: 'available',
    statusLabel: 'Plugin (MCP)',
    Actions: () => (
      <ConnectAction
        label="Connect"
        ariaLabel={`Connect ${plugin.name}`}
        loading={adder.pending(plugin.url)}
        onClick={() => void adder.add({ name: plugin.name, url: plugin.url })}
      />
    ),
  };
}

/** The row that leads the list: add any plugin by its URL. */
export function addPluginItem(onAdd: () => void): IntegrationItem {
  return {
    id: 'add-plugin',
    name: ADD_PLUGIN_DESCRIPTION,
    kind: 'mcp',
    icon: <PlugsIcon class="size-5 text-ink-muted" />,
    description:
      'Paste the address of any MCP server, the plugins Claude and ChatGPT use.',
    categories: ['Custom MCP'],
    status: 'available',
    statusLabel: 'Any app',
    Actions: () => (
      <ConnectAction
        label="Add"
        ariaLabel={ADD_PLUGIN_LABEL}
        variant="neutral"
        onClick={onAdd}
      />
    ),
  };
}
