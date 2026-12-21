import { TaskOrderPanel } from '@app/features/orders/components/order-on-task';
import { Show } from 'solid-js';
import { useMarkdownDocument } from '../context/markdown-document-context';

/** A task carrying a marketplace order shows the order under its properties. */
export function InlineTaskOrder() {
  const { documentId, kind } = useMarkdownDocument();
  return (
    <Show when={kind() === 'task'}>
      <TaskOrderPanel taskId={documentId()} />
    </Show>
  );
}
