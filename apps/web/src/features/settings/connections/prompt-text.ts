/** The slice of a serialized Lexical node that carries text. */
type TextNode = {
  type?: string;
  text?: string;
  children?: TextNode[];
};

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'quote', 'listitem']);

/**
 * The plain text of a saved prompt (a snippet's serialized editor state):
 * text nodes joined, one line per paragraph, heading or list item.
 */
export function promptText(state: { root?: TextNode } | undefined): string {
  const lines: string[] = [];
  const walk = (node: TextNode, line: { text: string }) => {
    if (node.type === 'linebreak') {
      line.text += '\n';
      return;
    }
    if (typeof node.text === 'string') line.text += node.text;
    for (const child of node.children ?? []) {
      if (BLOCK_TYPES.has(child.type ?? '')) {
        const inner = { text: '' };
        walk(child, inner);
        lines.push(inner.text);
      } else {
        walk(child, line);
      }
    }
  };
  const root = { text: '' };
  if (state?.root) walk(state.root, root);
  if (root.text) lines.push(root.text);
  return lines.join('\n').trim();
}
