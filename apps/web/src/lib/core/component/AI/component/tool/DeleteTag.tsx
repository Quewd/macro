import { TrashIcon as Trash } from '@ui/icons';
import { BaseTool } from './BaseTool';
import { createToolRenderer } from './ToolRenderer';

const handler = createToolRenderer({
  name: 'DeleteTag',
  render: (ctx) => (
    <BaseTool icon={Trash} renderContext={ctx.renderContext} type="call">
      {ctx.response ? 'Deleted tag' : 'Delete tag'}
    </BaseTool>
  ),
});

export const deleteTagHandler = handler;
