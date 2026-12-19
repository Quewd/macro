import { createInputState } from './create-input-state';
import type { MentionsTracker } from './mentions-tracker';
import type { InputAttachmentTracker, InputSnapshot } from './types';

/**
 * Input state for a conversation that doesn't exist yet (DraftComposer).
 * Send clears the editor before the request; when `onSend` throws, the same
 * draft goes back into the editor, so a failed first message never looks sent.
 */
export function createDraftInputState(options: {
  mentionsTracker: MentionsTracker;
  attachmentTracker: InputAttachmentTracker;
  editor: { clear: () => void; setMarkdown: (markdown: string) => void };
  attachFiles: (files: File[]) => Promise<void>;
  onSend: (snapshot: InputSnapshot) => Promise<void>;
}) {
  return createInputState({
    initialInput: { mode: 'channel' as const },
    mentions: options.mentionsTracker.mentions,
    attachmentTracker: options.attachmentTracker,
    clearComposer: () => options.editor.clear(),
    clearInput: () => options.editor.clear(),
    restoreEditor: (snapshot) => {
      options.editor.setMarkdown(snapshot.value);
      options.mentionsTracker.setMentions(snapshot.mentions);
    },
    attachFiles: options.attachFiles,
    callbacks: { onSend: options.onSend },
  });
}
