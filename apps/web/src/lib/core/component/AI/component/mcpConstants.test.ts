import { createRoot } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

  it('tells a local stack user how Claude Code trusts the local certificate', () => {
    const [claude, codex] = mcpSetup(
      'https://localhost:8090/mcp/mcp',
      true
    ).cliCommands;
    expect(claude.note).toContain(
      'NODE_EXTRA_CA_CERTS=<this repo>/infra/local/certs/ca.pem'
    );
    expect(codex.note).toBeUndefined();
    expect(
      mcpSetup('https://example.test/mcp/mcp').cliCommands[0].note
    ).toBeUndefined();
  });

  it("points a local stack at its own backend's MCP endpoint", () => {
    expect(localStackMcpUrl('http://localhost:3009/agent-harness')).toBe(
      'http://localhost:3009/mcp/mcp'
    );
    expect(localStackMcpUrl('https://localhost:8090/agent-harness')).toBe(
      'https://localhost:8090/mcp/mcp'
    );
  });

  it("points outside a local stack at Quewd's hosted backend", () => {
    expect(mcpServerUrl()).toBe('https://v2-api.quewd.com/mcp/mcp');
  });

  describe('a release build on a hosted backend', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.resetModules();
    });

    it('shows the hosted address without the local-certificate note and never asks for local metadata', async () => {
      vi.stubEnv('MODE', 'production');
      vi.stubEnv('VITE_QUEWD_BACKEND_ORIGIN', 'https://quewd.com');
      vi.stubEnv('VITE_LOCAL_STACK', '');
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      vi.resetModules();
      const mod = await import('./mcpConstants');
      const setup = createRoot((dispose) => {
        const value = mod.createMcpSetup()();
        dispose();
        return value;
      });
      expect(setup.url).toBe('https://quewd.com/mcp/mcp');
      expect(setup.cliCommands[0].note).toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
