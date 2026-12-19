import { createRoot } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { createInputAttachmentTracker } from '../attachment-tracker';
import { createDraftInputState } from '../draft-input-state';
import { createMentionsTracker } from '../mentions-tracker';

function setup(onSend: () => Promise<void>) {
  let text = '';
  const editor = {
    clear: vi.fn(() => {
      text = '';
    }),
    setMarkdown: vi.fn((markdown: string) => {
      text = markdown;
    }),
  };
  const mentionsTracker = createMentionsTracker();
  const state = createDraftInputState({
    mentionsTracker,
    attachmentTracker: createInputAttachmentTracker(),
    editor,
    attachFiles: async () => {},
    onSend: vi.fn(onSend),
  });
  const type = (value: string) => {
    text = value;
    state.setValue(value);
  };
  return { state, editor, type, text: () => text };
}

describe('draft composer send', () => {
  it('puts the text back in the editor when the first message fails', async () => {
    await createRoot(async (dispose) => {
      const { state, type, text } = setup(async () => {
        throw new Error(
          'Could not send your message. Your draft has been kept.'
        );
      });
      type('hello from phone');
      await expect(state.commands.send()).rejects.toThrow(
        'draft has been kept'
      );
      expect(text()).toBe('hello from phone');
      expect(state.view().value).toBe('hello from phone');
      dispose();
    });
  });

  it('clears the editor when the message goes out', async () => {
    await createRoot(async (dispose) => {
      const { state, type, text, editor } = setup(async () => {});
      type('sent');
      await expect(state.commands.send()).resolves.toBe(true);
      expect(text()).toBe('');
      expect(editor.setMarkdown).not.toHaveBeenCalled();
      dispose();
    });
  });

  it('keeps a newer draft typed while the failed send was in flight', async () => {
    await createRoot(async (dispose) => {
      let fail!: () => void;
      const { state, type, text, editor } = setup(
        () =>
          new Promise<void>((_resolve, reject) => {
            fail = () => reject(new Error('down'));
          })
      );
      type('first');
      const sending = state.commands.send();
      type('second');
      fail();
      await expect(sending).rejects.toThrow('down');
      expect(text()).toBe('second');
      expect(editor.setMarkdown).not.toHaveBeenCalled();
      dispose();
    });
  });
});
