import { createSignal } from 'solid-js';

/**
 * Whether Qapture's options are showing. Kept apart from the recorder so the
 * create menu can ask for them without loading the recorder; the rail button
 * shows them, and ignores the request while a recording is running.
 */
const [qaptureOpen, setQaptureOpen] = createSignal(false);

export { qaptureOpen, setQaptureOpen };

/** Asks for Qapture's options from anywhere in the app. */
export function openQapture() {
  setQaptureOpen(true);
}
