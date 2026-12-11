import { urlPreview } from './model';

/**
 * Apps whose vendor runs a remote MCP server Quewd can sign in to by itself
 * (it registers its own client), so they connect as plugins by URL with no
 * app of Quewd's registered at the vendor.
 */
export type SuggestedPlugin = {
  /** The integration row it stands in for. */
  id: 'linear' | 'notion' | 'granola';
  name: string;
  url: string;
  /** What q. can do with it once connected. */
  description: string;
};

export const SUGGESTED_PLUGINS: readonly SuggestedPlugin[] = [
  {
    id: 'linear',
    name: 'Linear',
    url: 'https://mcp.linear.app/mcp',
    description: 'q. can create, read, and update Linear issues.',
  },
  {
    id: 'notion',
    name: 'Notion',
    url: 'https://mcp.notion.com/mcp',
    description: 'q. can search and read your Notion pages and wikis.',
  },
  {
    id: 'granola',
    name: 'Granola',
    url: 'https://mcp.granola.ai/mcp',
    description: 'q. can search and read your Granola meetings.',
  },
];

export function suggestedPlugin(id: string): SuggestedPlugin | undefined {
  return SUGGESTED_PLUGINS.find((plugin) => plugin.id === id);
}

/** Whether a server added by URL is this plugin, compared as settings shows addresses. */
export function isPluginServer(plugin: SuggestedPlugin, subtitle: string) {
  return urlPreview(plugin.url) === subtitle;
}
