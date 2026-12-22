import { openAgentsPage } from '@app/features/agents-view/primitives/open-page';
import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import type { ComposerToolsConfig } from '@core/component/LexicalMarkdown/builder/types';
import { INSERT_TOOL_MENTION_COMMAND } from '@core/component/LexicalMarkdown/plugins/mentions';
import { requestConnectApp } from '@core/connectors/pendingConnect';
import { useConnectors } from '@queries/connectors';
import type { LexicalEditor } from 'lexical';
import { type Accessor, createMemo } from 'solid-js';
import {
  appTools,
  type BuiltinNameKey,
  builtinTools,
  type ComposerTool,
  filterTools,
  toolMentionFor,
} from '../core/tools';

/** Translate a built-in tool's name. */
export const translateToolName = (key: BuiltinNameKey) => t(key);

/**
 * The tools an AI message box lists, narrowed by what the person typed:
 * built-in tools first, then the person's own connected apps, then apps they
 * can still connect. Reads connections only while `enabled`.
 */
export function useComposerTools(
  config: Accessor<ComposerToolsConfig | undefined>,
  term: Accessor<string>,
  enabled: Accessor<boolean>
) {
  const apps = () => config()?.appsAvailable?.() ?? true;
  const connectors = useConnectors({
    enabled: () => !!config() && apps() && enabled(),
  });
  const all = createMemo((): ComposerTool[] => {
    const current = config();
    if (!current) return [];
    const runtime = current.runtime();
    return [
      ...builtinTools({
        runtime,
        imageAvailable: current.imageAvailable?.() ?? false,
        designAvailable: !!current.onDesign,
      }),
      ...(apps() ? appTools(connectors.list()) : []),
    ];
  });
  const tools = createMemo(() => filterTools(all(), term(), translateToolName));
  return {
    tools,
    loading: () => apps() && !connectors.ready() && !connectors.error(),
    error: connectors.error,
  };
}

/**
 * What picking an entry does: tag the tool with a chip, switch the box into
 * AI Design, or start connecting an app. `beforeInsert` clears the menu's
 * search text first.
 */
export function useToolPicker(
  editor: Accessor<LexicalEditor>,
  config: Accessor<ComposerToolsConfig | undefined>
) {
  const layout = useSplitLayout();
  return (tool: ComposerTool, beforeInsert: () => void) => {
    beforeInsert();
    if (tool.kind === 'connect') {
      // Integrations picks this up and starts connecting the app.
      requestConnectApp(tool.appSlug);
      openAgentsPage(layout, 'connections');
      return;
    }
    if (tool.kind === 'builtin' && tool.action === 'design') {
      config()?.onDesign?.();
      return;
    }
    const chip = toolMentionFor(tool, translateToolName);
    if (chip) editor().dispatchCommand(INSERT_TOOL_MENTION_COMMAND, chip);
  };
}
