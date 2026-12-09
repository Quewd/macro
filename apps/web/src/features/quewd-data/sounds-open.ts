import { createSignal } from 'solid-js';

/** Whether the Assets pane shows Sounds instead of the folder view. */
const [soundsOpen, setSoundsOpen] = createSignal(false);
export { setSoundsOpen, soundsOpen };
