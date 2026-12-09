import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewComment } from './types';

const captureMock = vi.fn<() => Promise<string | null>>();
vi.mock('./screenshot', () => ({
  captureWithOutline: () => captureMock(),
}));

const { mountReviewMode } = await import('./review-ui');

let unmount: () => void;
let saved: ReviewComment[];
let writes: {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}[];

function fakeFetch(url: string, init?: RequestInit) {
  const method = init?.method ?? 'GET';
  const json = (body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  if (url === '/__review/token') return json({ token: 'tok' });
  if (url === '/__review/comments') return json(saved);
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  writes.push({
    method,
    url,
    headers: init?.headers as Record<string, string>,
    body,
  });
  if (method === 'POST') {
    const c = {
      ...body,
      id: `id-${saved.length + 1}`,
      status: 'open',
      screenshot: 'shots/x.png',
      screenshotPath: '/x.png',
    } as ReviewComment;
    saved.push(c);
    return json(c);
  }
  if (method === 'PUT') {
    const id = url.split('/').pop();
    const c = saved.find((x) => x.id === id) as ReviewComment;
    Object.assign(c, body);
    return json(c);
  }
  return json({ ok: true });
}

const root = () =>
  document.getElementById('__review-mode-root')?.shadowRoot as ShadowRoot;
const q = <T extends Element>(sel: string) => root().querySelector(sel) as T;
const flush = () => new Promise((r) => setTimeout(r, 0));

function key(
  init: KeyboardEventInit,
  type = 'keydown',
  target: EventTarget = window
) {
  target.dispatchEvent(
    new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init })
  );
}

beforeEach(() => {
  saved = [];
  writes = [];
  captureMock.mockResolvedValue('data:image/png;base64,AAAA');
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  document.body.innerHTML = '<button id="target">Target</button>';
  unmount = mountReviewMode();
});

afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

async function commentOnTarget(text: string) {
  key({ key: 'Alt', altKey: true });
  const button = document.getElementById('target') as HTMLElement;
  button.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, altKey: true })
  );
  const ta = q<HTMLTextAreaElement>('textarea');
  ta.value = text;
  key({ key: 'Enter' }, 'keydown', ta);
  await flush();
  await flush();
}

describe('review overlay', () => {
  it('mounts a pill and toggles with Cmd+Shift+/', () => {
    expect(q('.pill').textContent).toBe('Comment');
    key({ key: '?', code: 'Slash', metaKey: true, shiftKey: true });
    expect(q('.pill').textContent).toContain('Comment mode on');
    expect(q('.panel')).not.toBeNull();
  });

  it('leaves Cmd+Shift+C (Copy link) alone', () => {
    const e = new KeyboardEvent('keydown', {
      key: 'c',
      code: 'KeyC',
      metaKey: true,
      shiftKey: true,
      cancelable: true,
    });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(q('.pill').textContent).toBe('Comment');
  });

  it('Alt+click is swallowed, saves with token and selector, and shows a numbered entry', async () => {
    key({ key: '?', code: 'Slash', metaKey: true, shiftKey: true });
    const appClick = vi.fn();
    document.getElementById('target')?.addEventListener('click', appClick);
    await commentOnTarget('bigger please');
    expect(appClick).not.toHaveBeenCalled();
    const post = writes.find(
      (w) => w.method === 'POST'
    ) as (typeof writes)[number];
    expect(post.headers['x-review-token']).toBe('tok');
    expect((post.body as { selector: string }).selector).toBe('#target');
    expect((post.body as { png: string }).png).toContain('data:image/png');
    expect(q('.item .num').textContent).toBe('1');
  });

  it('plain clicks still reach the app while review mode is on', () => {
    key({ key: '?', code: 'Slash', metaKey: true, shiftKey: true });
    const appClick = vi.fn();
    document.getElementById('target')?.addEventListener('click', appClick);
    document.getElementById('target')?.click();
    expect(appClick).toHaveBeenCalledTimes(1);
    expect(q('textarea')).toBeNull();
  });

  it('refuses to save and keeps the draft when the screenshot fails', async () => {
    captureMock.mockResolvedValue(null);
    key({ key: '?', code: 'Slash', metaKey: true, shiftKey: true });
    await commentOnTarget('no shot');
    expect(writes.find((w) => w.method === 'POST')).toBeUndefined();
    expect(q<HTMLTextAreaElement>('textarea').value).toBe('no shot');
    expect(q('.toast').textContent).toContain('Screenshot failed');
  });

  it('resolved comments are hidden until the toggle is on', async () => {
    key({ key: '?', code: 'Slash', metaKey: true, shiftKey: true });
    await commentOnTarget('fix me');
    const resolve = Array.from(root().querySelectorAll('button.small')).find(
      (b) => b.textContent === 'Resolve'
    ) as HTMLButtonElement;
    resolve.click();
    await flush();
    await flush();
    expect(root().querySelector('.item')).toBeNull();
    (
      Array.from(root().querySelectorAll('button.small')).find(
        (b) => b.textContent === 'Resolved'
      ) as HTMLButtonElement
    ).click();
    expect(root().querySelector('.item')).not.toBeNull();
  });
});
