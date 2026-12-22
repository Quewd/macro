import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor,
} from 'lexical';
import { describe, expect, it } from 'vitest';
import { replaceYapWithOriginal } from './composer-dictation';

function editorWith(text: string) {
  const editor = createEditor({
    onError: (error) => {
      throw error;
    },
  });
  editor.update(
    () => {
      const paragraph = $createParagraphNode();
      paragraph.append($createTextNode(text));
      $getRoot().append(paragraph);
    },
    { discrete: true }
  );
  return editor;
}

const read = (editor: ReturnType<typeof createEditor>) =>
  editor.getEditorState().read(() => $getRoot().getTextContent());

describe('Show original', () => {
  it('swaps the Yap at the end of the draft for the words as spoken', () => {
    const editor = editorWith('Hi team. Meet Todd Fri 3 PM.');
    replaceYapWithOriginal(
      editor,
      'Meet Todd Fri 3 PM.',
      'so um can we meet Todd on Friday at like 3 PM'
    );
    expect(read(editor)).toBe(
      'Hi team. so um can we meet Todd on Friday at like 3 PM'
    );
  });

  it('keeps both when the draft was edited after the Yap', () => {
    const editor = editorWith('Meet Todd Fri 3 PM. Also bring the deck');
    replaceYapWithOriginal(
      editor,
      'Meet Todd Fri 3 PM.',
      'meet Todd Friday 3 PM'
    );
    const text = read(editor);
    expect(text).toContain('Meet Todd Fri 3 PM. Also bring the deck');
    expect(text).toContain('meet Todd Friday 3 PM');
  });
});
