/**
 * What the round button at the end of a composer is, as in Codex: an empty box
 * offers Yap (the audio-wave button), and anything to send turns it into Send.
 * A running reply with nothing typed offers Stop. Dictation in progress keeps
 * Send there, so the recording panel's own confirm is the only voice action.
 */
export type SendSlot = 'send' | 'yap' | 'stop';

export function composerSendSlot(state: {
  /** Text or an attachment is in the box. */
  hasContent: boolean;
  /** This composer can Yap (dictation is available here). */
  canYap: boolean;
  /** A reply is running and can be stopped. */
  canStop?: boolean;
  /** A dictation session is open. */
  dictating?: boolean;
}): SendSlot {
  if (state.hasContent) return 'send';
  if (state.canStop) return 'stop';
  if (state.canYap && !state.dictating) return 'yap';
  return 'send';
}
