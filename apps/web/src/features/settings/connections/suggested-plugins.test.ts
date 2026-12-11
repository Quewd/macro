import { describe, expect, it, vi } from 'vitest';

vi.mock('@queries/connectors', () => ({}));
vi.mock('@core/component/Toast/Toast', () => ({ toast: {} }));

const { pluginNameFromUrl } = await import('./add-plugin');
const { isPluginServer, SUGGESTED_PLUGINS, suggestedPlugin } = await import(
  './suggested-plugins'
);

describe('suggested plugins', () => {
  it('are the vendors that run a self-registering MCP server', () => {
    expect(SUGGESTED_PLUGINS.map((plugin) => plugin.url)).toEqual([
      'https://mcp.linear.app/mcp',
      'https://mcp.notion.com/mcp',
      'https://mcp.granola.ai/mcp',
    ]);
    expect(suggestedPlugin('slack')).toBeUndefined();
  });

  it('recognise a server already added, by the address settings shows', () => {
    const linear = suggestedPlugin('linear');
    if (!linear) throw new Error('Linear is suggested');
    expect(isPluginServer(linear, 'mcp.linear.app/mcp')).toBe(true);
    expect(isPluginServer(linear, 'mcp.notion.com/mcp')).toBe(false);
  });
});

describe('pluginNameFromUrl', () => {
  it('names a server by its host’s main word, readably', () => {
    expect(pluginNameFromUrl('https://mcp.deepwiki.com/mcp')).toBe('Deepwiki');
    expect(pluginNameFromUrl('https://tools.example.com/mcp')).toBe('Example');
    expect(pluginNameFromUrl('https://api.github.com/mcp')).toBe('Github');
    expect(pluginNameFromUrl('http://localhost:3000/mcp')).toBe('Localhost');
    expect(pluginNameFromUrl('https://10.0.0.2/mcp')).toBe('10.0.0.2');
    expect(pluginNameFromUrl('not a url')).toBe('');
  });
});
