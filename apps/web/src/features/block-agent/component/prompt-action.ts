/**
 * The composer's prompt action: what a draft and its attachment chips become
 * on the wire.
 *
 * Kept apart from the composer component so the shape can be tested without
 * standing up the session context the component reads.
 */

import type { InputAttachmentData } from '@channel/Input';
import { staticFileReferenceEndpoint } from '@core/constant/servers';
import { stripAgentContext } from '@macro-inc/lexical-core/utils/parsers';
import type {
  FoldedMessage,
  TurnState,
} from '@service-agent-fold/generated/types';
import type {
  AgentPromptAction,
  PromptAttachment,
} from '@service-agent-harness/generated/schemas';
import { isControlMessage } from '../state/control-message';
import { isNotificationMessage } from '../state/notification-message';

/**
 * The prompt attachment for an uploaded file: the static file service URL
 * the agent fetches it from, plus what the chip knew about it.
 */
function promptAttachmentOf(attachment: InputAttachmentData): PromptAttachment {
  return {
    uri: staticFileReferenceEndpoint(attachment.id),
    name: attachment.name,
    ...(attachment.mimeType ? { mimeType: attachment.mimeType } : {}),
    ...(attachment.size !== undefined ? { size: attachment.size } : {}),
  };
}

/**
 * The prompt action for a draft and its attachments.
 *
 * A file still uploading is left out rather than sent half-there, and with
 * nothing to send the field is omitted entirely, so a plain prompt stays the
 * shape it has always been on the wire.
 */
export function promptActionOf(
  markdown: string,
  attachments: InputAttachmentData[]
): AgentPromptAction & { type: 'prompt' } {
  const ready = attachments
    .filter((attachment) => !attachment.pending)
    .map(promptAttachmentOf);
  return {
    type: 'prompt',
    prompt: markdown,
    ...(ready.length > 0 ? { attachments: ready } : {}),
  };
}

/**
 * The words of the prompt a reply answered: the nearest user prompt before
 * the reply with `replyKey`, skipping controls and event notifications (which
 * the fold also authors as the user). The harness's context wrapper is
 * stripped, so a retry sends what the person typed. Undefined when the reply
 * is not in the transcript or nothing before it was a prompt with words.
 */
export function previousPromptText(
  messages: readonly FoldedMessage[],
  replyKey: string
): string | undefined {
  const at = messages.findIndex((message) => message.key === replyKey);
  for (let index = at - 1; index >= 0; index--) {
    const message = messages[index]!;
    if (message.author.kind !== 'user') continue;
    if (isControlMessage(message) || isNotificationMessage(message)) continue;
    const text = message.parts
      .flatMap((part) =>
        part.kind === 'text' ? [stripAgentContext(part.text)] : []
      )
      .join('\n')
      .trim();
    return text || undefined;
  }
  return undefined;
}

/**
 * The action Try again issues for a reply: its prompt, re-sent as a new
 * prompt. Undefined when there is nothing to re-send.
 */
export function retryActionOf(
  messages: readonly FoldedMessage[],
  replyKey: string
): (AgentPromptAction & { type: 'prompt' }) | undefined {
  const text = previousPromptText(messages, replyKey);
  return text === undefined ? undefined : promptActionOf(text, []);
}

/**
 * A turn is open (or about to be): a retry would queue behind it, so Try
 * again stays hidden.
 */
export function turnIsBusy(turn: TurnState): boolean {
  return turn === 'starting' || turn === 'running' || turn === 'blocked';
}
