import { openYap } from '../primitives/yap-store';
import { rowLine, threadToYap, YAP_ROW } from './dom';

const rowOf = (messageId: string) =>
  [...document.querySelectorAll<HTMLElement>(YAP_ROW)].find(
    (row) => row.dataset.messageId === messageId
  );

/** Yap one message, from its action menu (also the phone path, where text selection is off). */
export function yapMessage(messageId: string) {
  const row = rowOf(messageId);
  if (!row) return;
  const { author, text } = rowLine(row);
  void openYap(author ? `${author}: ${text}` : text, 1);
}

/** Yap every message of the thread the message sits in. */
export function yapThread(messageId: string) {
  const row = rowOf(messageId);
  const thread = row && threadToYap(row);
  if (thread) void openYap(thread.text, thread.rows);
}
