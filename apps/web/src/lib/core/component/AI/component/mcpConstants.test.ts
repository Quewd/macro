import { describe, expect, it } from 'vitest';
import { localStackMcpUrl, mcpServerUrl, mcpSetup } from './mcpConstants';

describe('MCP server setup', () => {
  it('files the server under quewd in every client', () => {
    const setup = mcpSetup('https://example.test/mcp/mcp');
    expect(JSON.parse(setup.config)).toEqual({
      mcpServers: {
        quewd: { type: 'http', url: 'https://example.test/mcp/mcp' },
      },
    });
    expect(setup.cliCommands.map((item) => item.command)).toEqual([
      'claude mcp add --transport http quewd https://example.test/mcp/mcp',
      'codex mcp add quewd --url https://example.test/mcp/mcp',
    ]);
    expect(JSON.stringify(setup)).not.toMatch(/\bmacro\b/i);
  });

  it("points a local stack at its own backend's MCP endpoint", () => {
    expect(localStackMcpUrl('http://localhost:3009/agent-harness')).toBe(
      'http://localhost:3009/mcp/mcp'
    );
    expect(localStackMcpUrl('https://localhost:8090/agent-harness')).toBe(
      'https://localhost:8090/mcp/mcp'
    );
  });

  it('keeps the hosted server outside a local stack', () => {
    expect(mcpServerUrl()).toBe('https://mcp-server.macro.com/mcp');
  });
});
