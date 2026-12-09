import type { ReviewCommentInput } from './types';

/** Host element id of the review-mode overlay; its own DOM is never commented on. */
export const REVIEW_HOST_ID = '__review-mode-root';

function escapeIdent(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
}

function escapeAttr(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function isUnique(doc: Document, selector: string, el: Element): boolean {
  try {
    const found = doc.querySelectorAll(selector);
    return found.length === 1 && found[0] === el;
  } catch {
    return false;
  }
}

function segment(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const testId = el.getAttribute('data-testid');
  if (testId) return `${tag}[data-testid="${escapeAttr(testId)}"]`;
  const parent = el.parentElement;
  if (!parent) return tag;
  const sameTag = Array.from(parent.children).filter(
    (c) => c.tagName === el.tagName
  );
  if (sameTag.length === 1) return tag;
  return `${tag}:nth-of-type(${sameTag.indexOf(el) + 1})`;
}

/**
 * A CSS selector that resolves back to exactly `el`: `#id` or `[data-testid]`
 * when that alone is unique, otherwise the shortest ancestor path (stopping at
 * the nearest uniquely identified ancestor) that is.
 */
export function buildSelector(el: Element): string {
  const doc = el.ownerDocument;
  const path: string[] = [];
  let current: Element | null = el;
  while (current && current !== doc.documentElement) {
    if (current.id) {
      const idSel = `#${escapeIdent(current.id)}`;
      if (isUnique(doc, idSel, current)) {
        path.unshift(idSel);
        break;
      }
    }
    path.unshift(segment(current));
    const candidate = path.join(' > ');
    if (current.getAttribute('data-testid') && isUnique(doc, candidate, el)) {
      return candidate;
    }
    current = current.parentElement;
  }
  const full = path.join(' > ');
  if (isUnique(doc, full, el)) return full;
  // Fall back to an absolute nth-child path from <body>.
  const absolute: string[] = [];
  let node: Element | null = el;
  while (node && node !== doc.documentElement) {
    const parent: Element | null = node.parentElement;
    if (!parent) break;
    absolute.unshift(
      `${node.tagName.toLowerCase()}:nth-child(${Array.from(parent.children).indexOf(node) + 1})`
    );
    node = parent;
  }
  return `html > ${absolute.join(' > ')}`;
}

function collapse(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

export type ElementInfo = Omit<
  ReviewCommentInput,
  'text' | 'png' | 'createdAt'
>;

/** Everything about the clicked element and page that a worker needs to find it again. */
export function describeElement(el: Element): ElementInfo {
  const doc = el.ownerDocument;
  const win = doc.defaultView as Window;
  const rect = el.getBoundingClientRect();
  const loc = win.location;
  return {
    route: `${loc.pathname}${loc.search}${loc.hash}`,
    url: loc.href,
    pageTitle: doc.title,
    selector: buildSelector(el),
    testId: el.closest('[data-testid]')?.getAttribute('data-testid') ?? null,
    ariaLabel: el.closest('[aria-label]')?.getAttribute('aria-label') ?? null,
    elementText: collapse(el.textContent ?? '', 200),
    elementTag: el.tagName.toLowerCase(),
    bbox: {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    },
    viewport: {
      width: win.innerWidth,
      height: win.innerHeight,
      devicePixelRatio: win.devicePixelRatio || 1,
    },
    theme:
      doc.documentElement.dataset.themeLight === 'true'
        ? 'light'
        : doc.documentElement.dataset.themeLight === 'false'
          ? 'dark'
          : 'unknown',
  };
}
