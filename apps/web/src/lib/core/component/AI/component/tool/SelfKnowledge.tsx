import QuewdLogo from '@icon/quewd.svg';
import { BaseTool } from './BaseTool';
import { createToolRenderer } from './ToolRenderer';

/**
 * `SelfKnowledge` renders as a standard tool row: the Quewd mark and a "Self
 * knowledge" label. The about-Quewd page it returns is self-reflection the
 * model did, not an action the user needs to inspect, so the result is hidden
 * and the row has no expand toggle.
 */
const handler = createToolRenderer({
  name: 'SelfKnowledge',
  render: (ctx) => (
    <BaseTool icon={QuewdLogo} renderContext={ctx.renderContext} type="call">
      Self knowledge
    </BaseTool>
  ),
});

export const selfKnowledgeHandler = handler;
