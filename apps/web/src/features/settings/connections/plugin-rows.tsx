import { fireAndForget } from '@core/util/fireAndForget';
import { ConnectAction } from '../integration-ui';
import type { useAddPlugin } from './add-plugin';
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
        onClick={() =>
          fireAndForget(
            adder.add({ name: plugin.name, url: plugin.url }),
            'plugin-rows'
          )
        }
      />
    ),
  };
}
