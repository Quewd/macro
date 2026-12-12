import { type Accessor, createSignal } from 'solid-js';

/** What the person is typing right now, and in which session. */
const [current, setCurrent] = createSignal<{ id?: string; text: string }>({
  text: '',
});

/** The agent composer reports its text here so iQ can watch it. */
export function reportComposerDraft(id: string | undefined, text: string) {
  setCurrent({ id, text });
}

/** The text being typed into session `id`'s composer. */
export function composerDraftFor(
  id: Accessor<string | undefined>
): Accessor<string> {
  return () => {
    const draft = current();
    return draft.id === id() ? draft.text : '';
  };
}

/** Opens the Customize iQ panel from anywhere in iQ's thread. */
export const [pickerOpen, setPickerOpen] = createSignal(false);
