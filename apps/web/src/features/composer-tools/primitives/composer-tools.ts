import { t } from '@app/lib/i18n';
import type { ComposerToolsConfig } from '@core/component/LexicalMarkdown/builder/types';
import { INSERT_TOOL_MENTION_COMMAND } from '@core/component/LexicalMarkdown/plugins/mentions';
import { useQuery } from '@tanstack/solid-query';
import type { LexicalEditor } from 'lexical';
import { type Accessor, createMemo } from 'solid-js';
import {
  type BuiltinNameKey,
  builtinTools,
  type ComposerTool,
  filterTools,
  toolMentionFor,
} from '../core/tools';
import { imageAvailableQueryOptions } from '../queries/image-makers';

/** Translate a built-in tool's name. */
export const translateToolName = (key: BuiltinNameKey) => t(key);

/**
 * The built-in tools an AI message box lists in `/`, narrowed by what the
 * person typed. Asks the server about image makers only while `enabled`.
 */
export function useComposerTools(
  config: Accessor<ComposerToolsConfig | undefined>,
  term: Accessor<string>,
  enabled: Accessor<boolean>
) {
  const images = useQuery(() => ({
    ...imageAvailableQueryOptions(),
    enabled: !!config() && config()?.runtime() === 'quewd' && enabled(),
  }));
  const imageAvailable = () => images.isSuccess && images.data === true;
  const all = createMemo((): ComposerTool[] => {
    const current = config();
    if (!current) return [];
    return builtinTools({
      runtime: current.runtime(),
      imageAvailable: imageAvailable(),
      designAvailable: !!current.onDesign,
    });
  });
  const tools = createMemo(() => filterTools(all(), term(), translateToolName));
  return { tools };
}

/**
 * What picking an entry does: tag the tool with a chip, or switch the box
 * into AI Design. `beforeInsert` clears the menu's search text first.
 */
export function useToolPicker(
  editor: Accessor<LexicalEditor>,
  config: Accessor<ComposerToolsConfig | undefined>
) {
  return (tool: ComposerTool, beforeInsert: () => void) => {
    beforeInsert();
    if (tool.action === 'design') {
      config()?.onDesign?.();
      return;
    }
    const chip = toolMentionFor(tool, translateToolName);
    if (chip) editor().dispatchCommand(INSERT_TOOL_MENTION_COMMAND, chip);
  };
}
