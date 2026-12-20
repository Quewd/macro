import { AskQuewdButton } from '@app/features/chat/ChatWithAgentButton';
import { HeaderActionGroup } from '@components/app/HeaderActionGroup';
import { SidePanel } from '@components/app/side-panel';
import { Show } from 'solid-js';
import { useMarkdownName } from '../component/MarkdownNameProvider';
import { useMarkdownDocument } from '../context/markdown-document-context';
import { TaskHeaderRow } from './shared/task-header-row';

/**
 * Ask Quewd, shown before Share in a desktop document header. A task shows its actions as the icon row
 * instead (`TaskHeaderRow`), wherever it opens.
 */
export function MarkdownHeaderActions() {
  const { documentId, kind } = useMarkdownDocument();
  const { displayName } = useMarkdownName();

  return (
    <SidePanel.HeaderActions>
      <Show when={kind() !== 'task'} fallback={<TaskHeaderRow />}>
        <div class="flex shrink-0 items-center gap-1">
          <HeaderActionGroup label="Actions">
            <AskQuewdButton
              grouped
              entity={{
                type: 'document',
                id: documentId(),
                name: displayName() ?? '',
                fileType: 'md',
              }}
            />
          </HeaderActionGroup>
        </div>
      </Show>
    </SidePanel.HeaderActions>
  );
}
