import { AiChatEmptyState } from '@core/component/AI/component/AIChatEmptyState';
import { createControlledOpenSignal } from '@core/util/createControlledOpenSignal';
import { Dialog, Surface } from '@ui';
import { Show } from 'solid-js';

const [quewdMcpSetupOpen, setQuewdMcpSetupOpen] = createControlledOpenSignal(
  false,
  {
    id: 'macro-mcp-setup',
  }
);

export const openQuewdMcpSetupModal = () => {
  setQuewdMcpSetupOpen(true);
};

const _closeQuewdMcpSetupModal = () => {
  setQuewdMcpSetupOpen(false);
};

export function MacroMcpSetupModal() {
  return (
    <Show when={quewdMcpSetupOpen()}>
      <Dialog
        open={quewdMcpSetupOpen()}
        onOpenChange={setQuewdMcpSetupOpen}
        class="w-190"
      >
        <Surface depth={2} class="rounded-xl">
          <div class="*:max-h-[75vh]">
            <AiChatEmptyState />
          </div>
        </Surface>
      </Dialog>
    </Show>
  );
}
