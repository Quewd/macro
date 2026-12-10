import { withoutUnreadDot } from '../../core/conversation-waiting';
import { attentionGlyph } from '../../core/session-attention';
import { sessionRowStatus } from '../../core/session-status';
import { SessionStatusGlyph } from '../session-status-glyph/session-status-glyph';
import { useConversationRow } from './context';

export function ConversationRowStatus() {
  const row = useConversationRow();
  const state = () =>
    withoutUnreadDot(
      row.attention
        ? attentionGlyph(row.attention, !!row.failed)
        : sessionRowStatus(
            row.state,
            !!row.failed,
            !!row.unread,
            !!row.waiting
          ),
      row.waitingSince !== undefined
    );
  return (
    <span class="pointer-events-none relative flex size-(--sidebar-icon-slot) shrink-0 items-center justify-center">
      <SessionStatusGlyph state={state()} />
    </span>
  );
}
