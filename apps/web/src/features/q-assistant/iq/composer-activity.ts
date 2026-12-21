import { type Accessor, createSignal } from 'solid-js';

/** Which session's composer has its mic open right now, if any. */
const [listeningIn, setListeningIn] = createSignal<string>();

/** The agent composer reports here while its mic is open, so iQ can listen. */
export function reportComposerListening(
  id: string | undefined,
  listening: boolean
) {
  if (listening) {
    if (id) setListeningIn(id);
    return;
  }
  if (listeningIn() === id) setListeningIn(undefined);
}

/** Whether session `id`'s composer has its mic open. */
export function composerListeningFor(
  id: Accessor<string | undefined>
): Accessor<boolean> {
  return () => {
    const session = id();
    return session !== undefined && listeningIn() === session;
  };
}

/** Whether iQ is speaking a reply aloud; a voice reply player reports here. */
export const [iqSpeaking, reportIQSpeaking] = createSignal(false);

/** Opens the Customize iQ panel from anywhere in iQ's thread. */
export const [pickerOpen, setPickerOpen] = createSignal(false);
