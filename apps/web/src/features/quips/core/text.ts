export type QuipSegment =
  | { type: 'text'; value: string }
  | { type: 'tag'; value: string }
  | { type: 'mention'; value: string }
  | { type: 'link'; value: string };

/** The server stores a zero-width space when a quip is only pictures, video or a quote. */
const EMPTY_BODY = /^[​\s]*$/;
export const isEmptyBody = (body: string): boolean => EMPTY_BODY.test(body);

const WORD = /[A-Za-z0-9_]/;
const URL_AT = /^https?:\/\/[^\s<>"']+/;
const TRAILING = /[.,;:!?)\]}'"]+$/;

/**
 * Splits a quip into plain text, tags, mentions and links. A marker only
 * counts at the start of a word (so an address is no mention), as on the server.
 */
export function splitQuipText(body: string): QuipSegment[] {
  const out: QuipSegment[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ type: 'text', value: text });
    text = '';
  };
  const chars = [...body];
  for (let i = 0; i < chars.length; ) {
    const c = chars[i] as string;
    const previous = i > 0 ? (chars[i - 1] as string) : '';
    const atWordStart = !previous || !/[\p{L}\p{N}_]/u.test(previous);
    if ((c === 'h' || c === 'H') && atWordStart) {
      const match = URL_AT.exec(chars.slice(i).join(''));
      if (match) {
        const url = match[0].replace(TRAILING, '');
        flush();
        out.push({ type: 'link', value: url });
        i += [...url].length;
        continue;
      }
    }
    if ((c === '#' || c === '@') && atWordStart) {
      let j = i + 1;
      while (j < chars.length && WORD.test(chars[j] as string)) j++;
      const name = chars.slice(i + 1, j).join('');
      const max = c === '#' ? 40 : 20;
      const valid =
        c === '#'
          ? name.length >= 1 && name.length <= max && !/^\d+$/.test(name)
          : name.length >= 3 && name.length <= max;
      if (valid) {
        flush();
        out.push({
          type: c === '#' ? 'tag' : 'mention',
          value: name.toLowerCase(),
        });
        i = j;
        continue;
      }
    }
    text += c;
    i++;
  }
  flush();
  return out;
}
