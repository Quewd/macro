/**
 * Reading a conversation straight from the page. Every conversation surface
 * (channels, DMs, iQ and agent sessions, call transcripts, email threads,
 * external chat) marks its message rows with `data-yap-row`; this is the only
 * thing a surface has to do to get Yap.
 *
 *   data-yap-row            a message row
 *   data-yap-author="Name"  who wrote it (optional; else the row text carries it)
 *   data-yap-surface        a container holding one thread (optional; else the
 *                           rows' nearest common ancestor is the thread)
 *   data-yap-skip           inside a row: tool output, activity
 *   data-yap-email          on an email card: quoted replies are skipped too
 */

export const YAP_ROW = '[data-yap-row]';

export interface YapLine {
  author: string;
  text: string;
}

/** Plain visible text of a row, without parts marked `data-yap-skip`. */
export function rowText(row: Element): string {
  const clone = row.cloneNode(true) as Element;
  // An email card carries the whole quoted history; Yap reads only the new part.
  // Timestamps and toolbars are chrome, not words anyone said.
  const chrome =
    '[data-yap-skip], [data-yap-sender], time, [role="toolbar"], button';
  const skipping = row.hasAttribute('data-yap-email')
    ? `${chrome}, blockquote, .gmail_quote, .gmail_attr`
    : chrome;
  for (const skip of clone.querySelectorAll(skipping)) skip.remove();
  return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function rowLine(row: Element): YapLine {
  const author =
    (row as HTMLElement).dataset?.yapAuthor ??
    row.querySelector('[data-yap-sender]')?.textContent?.trim() ??
    '';
  let text = rowText(row);
  // The author is usually rendered inside the row already.
  if (author && text.startsWith(author))
    text = text.slice(author.length).trim();
  return { author, text };
}

export function formatTranscript(lines: YapLine[]): string {
  return lines
    .filter((line) => line.text)
    .map((line) => (line.author ? `${line.author}: ${line.text}` : line.text))
    .join('\n');
}

const closestRow = (node: Node | null): Element | null =>
  (node instanceof Element ? node : node?.parentElement)?.closest(YAP_ROW) ??
  null;

/**
 * What the current selection means to Yap, or undefined when it is not inside
 * a conversation. A selection inside one row is just the selected words; one
 * that crosses rows is those rows, whole.
 */
export function selectionToYap(
  selection: Selection | null
): { text: string; rows: number; surface: Element | null } | undefined {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  const startRow = closestRow(range.startContainer);
  const endRow = closestRow(range.endContainer);
  const root =
    range.commonAncestorContainer instanceof Element
      ? range.commonAncestorContainer
      : range.commonAncestorContainer.parentElement;
  if (!startRow && !endRow && !root?.querySelector(YAP_ROW)) return;
  const surface =
    (startRow ?? endRow ?? root)?.closest('[data-yap-surface]') ?? null;
  if (startRow && startRow === endRow) {
    const text = selection.toString().replace(/\s+/g, ' ').trim();
    if (!text) return;
    const { author } = rowLine(startRow);
    return { text: formatTranscript([{ author, text }]), rows: 1, surface };
  }
  const scope = root?.closest('[data-yap-surface]') ?? root;
  const rows = [...(scope ?? document).querySelectorAll(YAP_ROW)].filter(
    (row) => range.intersectsNode(row)
  );
  if (!rows.length) return;
  return {
    text: formatTranscript(rows.map(rowLine)),
    rows: rows.length,
    surface,
  };
}

/** The scrolling container a row lives in, the thread when nothing marks one. */
function scroller(from: Element): Element | null {
  for (let el = from.parentElement; el; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return el;
  }
  return null;
}

/** Every row of the thread that contains `from`; only loaded rows exist on the page. */
export function threadToYap(
  from: Element
): { text: string; rows: number } | undefined {
  const scope =
    from.closest('[data-yap-surface]') ?? scroller(from) ?? document.body;
  const rows = [...scope.querySelectorAll(YAP_ROW)];
  if (!rows.length) return;
  return { text: formatTranscript(rows.map(rowLine)), rows: rows.length };
}
