import { McpSetupCards } from '@core/component/AI/component/McpSetupCards';
import { AgentLessons } from './AgentLessons';
import { SettingsPage, SettingsSection } from './primitives';

/**
 * The "MCP server" tab: setup instructions for pointing other agents and MCP
 * clients (Claude Code, Codex, IDEs, ...) at Quewd's own MCP server. Managing
 * Quewd's outbound connectors lives on the Integrations tab (see
 * `Integrations.tsx`).
 */
export function Agent() {
  return (
    <SettingsPage
      title="Quewd MCP server"
      description="Connect other agents and tools to your Quewd workspace."
    >
      <SettingsSection title="Connect a client">
        <McpSetupCards class="max-w-none" />
      </SettingsSection>
      <AgentLessons />
    </SettingsPage>
  );
}
