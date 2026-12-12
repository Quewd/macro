/**
 * The block-level markdown the legal and help pages use: `## ` headings,
 * `- ` lists and paragraphs, with `[label](address)` links and `**bold**`
 * inside. The same rules quewd.com's legal pages used, so the text reads
 * the same; every function only uses its inputs.
 */
export type LegalBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'paragraph'; text: string };

/** A body split into blocks, in order. Inline marks stay in the text. */
export function legalBlocks(body: string): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  for (const chunk of body.split(/\n{2,}/)) {
    const lines = chunk
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const first = lines[0];
    if (!first) continue;
    if (lines.length === 1 && /^#{1,6} /.test(first)) {
      blocks.push({ kind: 'heading', text: first.replace(/^#{1,6} /, '') });
    } else if (lines.every((line) => line.startsWith('- '))) {
      blocks.push({ kind: 'list', items: lines.map((line) => line.slice(2)) });
    } else {
      blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    }
  }
  return blocks;
}

export type LegalInline =
  | { kind: 'text'; text: string; bold: boolean }
  | { kind: 'link'; text: string; href: string; internal: boolean };

const LINK = /\[([^\]\n]+)\]\(((?:mailto:|https:\/\/|\/)[^)\s]+)\)/g;

function marks(text: string): LegalInline[] {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((piece) =>
      piece.startsWith('**') && piece.endsWith('**') && piece.length > 4
        ? { kind: 'text', text: piece.slice(2, -2), bold: true }
        : { kind: 'text', text: piece, bold: false }
    );
}

/**
 * A run of text split at its links (mail, https and same-site addresses only)
 * and bold marks. A same-site link (`/privacy`) is `internal`: it opens the
 * V2 page at that address.
 */
export function legalInline(text: string): LegalInline[] {
  const pieces: LegalInline[] = [];
  let last = 0;
  for (const match of text.matchAll(LINK)) {
    const index = match.index ?? 0;
    if (index > last) pieces.push(...marks(text.slice(last, index)));
    const href = match[2] ?? '';
    pieces.push({
      kind: 'link',
      text: match[1] ?? '',
      href,
      internal: href.startsWith('/'),
    });
    last = index + match[0].length;
  }
  if (last < text.length) pieces.push(...marks(text.slice(last)));
  return pieces;
}
