import { fireAndForget } from '@core/util/fireAndForget';
import { describeElement, REVIEW_HOST_ID } from './element-info';
import { captureWithOutline } from './screenshot';
import {
  REVIEW_COMMENT_PATH,
  REVIEW_COMMENTS_PATH,
  REVIEW_TOKEN_HEADER,
  REVIEW_TOKEN_PATH,
  type ReviewComment,
  type ReviewCommentInput,
} from './types';

const SWALLOWED_MOUSE_EVENTS = [
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup',
  'dblclick',
  'contextmenu',
] as const;

const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; font-family: ui-sans-serif, system-ui, sans-serif; }
/* A slim tab flush with the right edge, halfway down: clear of every
   composer's send and mic corner and of the messages' margins. */
.pill { position: fixed; right: 0; top: 50%; transform: translateY(-50%) rotate(180deg); writing-mode: vertical-rl;
  pointer-events: auto; border: 0; border-radius: 0 8px 8px 0;
  padding: 12px 4px; font-size: 11px; font-weight: 600; color: #fff; background: #1a1a1a; cursor: pointer;
  box-shadow: 0 2px 10px rgba(0,0,0,.35); }
.pill.on { background: #ff2d55; }
.panel { position: fixed; right: 16px; bottom: 60px; width: 320px; max-height: 60vh; display: flex; flex-direction: column;
  pointer-events: auto; background: #151515; color: #eee; border-radius: 12px; box-shadow: 0 6px 24px rgba(0,0,0,.45); overflow: hidden; }
.head { padding: 10px 12px; font-size: 12px; border-bottom: 1px solid #333; display: flex; gap: 8px; align-items: center; }
.head b { flex: 1; font-size: 13px; }
.list { overflow: auto; padding: 6px; }
.item { padding: 8px; border-radius: 8px; font-size: 12px; display: grid; gap: 4px; }
.item:hover { background: #222; }
.num { display: inline-block; min-width: 18px; height: 18px; border-radius: 9px; background: #ff2d55; color: #fff;
  text-align: center; line-height: 18px; font-size: 11px; font-weight: 700; margin-right: 6px; }
.route { color: #999; font-size: 11px; word-break: break-all; }
.row { display: flex; gap: 6px; }
button.small { border: 1px solid #444; background: #222; color: #ddd; border-radius: 6px; font-size: 11px; padding: 2px 8px; cursor: pointer; }
button.small.active { background: #ff2d55; border-color: #ff2d55; color: #fff; }
textarea { width: 100%; min-height: 56px; resize: vertical; border-radius: 8px; border: 1px solid #555; background: #0e0e0e; color: #eee; padding: 6px; font-size: 13px; }
.composer { position: fixed; width: 280px; pointer-events: auto; background: #151515; color: #eee; padding: 8px; border-radius: 10px;
  box-shadow: 0 6px 24px rgba(0,0,0,.5); display: grid; gap: 6px; }
.hint { font-size: 11px; color: #999; }
.dot { position: fixed; width: 20px; height: 20px; margin: -10px 0 0 -10px; border-radius: 10px; background: #ff2d55; color: #fff;
  font-size: 11px; font-weight: 700; text-align: center; line-height: 20px; pointer-events: auto; cursor: pointer; box-shadow: 0 1px 6px rgba(0,0,0,.5); }
.outline { position: fixed; pointer-events: none; border: 2px solid #ff2d55; background: rgba(255,45,85,.08); border-radius: 3px; }
.toast { position: fixed; right: 16px; bottom: 60px; background: #7a1428; color: #fff; padding: 8px 12px; border-radius: 8px; font-size: 12px; pointer-events: none; }
`;

type Draft = {
  el: Element;
  info: ReturnType<typeof describeElement>;
  shot: Promise<string | null>;
};

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Mounts the review overlay. Dev/local builds only; see `index.tsx`. */
export function mountReviewMode(): () => void {
  if (document.getElementById(REVIEW_HOST_ID)) return () => {};

  const host = h('div');
  host.id = REVIEW_HOST_ID;
  const shadow = host.attachShadow({ mode: 'open' });
  const style = h('style');
  style.textContent = STYLE;
  shadow.append(style);
  const layer = h('div');
  shadow.append(layer);
  host.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  document.body.append(host);

  let enabled = false;
  let pin = false;
  let altHeld = false;
  let comments: ReviewComment[] = [];
  let draft: Draft | null = null;
  let hovered: Element | null = null;
  let toast = '';
  let editingId: string | null = null;
  let composerText = '';
  let showResolved = false;

  const inHost = (e: Event) => e.composedPath().includes(host);
  const visibleComments = () =>
    showResolved ? comments : comments.filter((c) => c.status !== 'resolved');
  const picking = () => enabled && (pin || altHeld);

  let token: Promise<string> | null = null;
  const getToken = () => {
    token ??= fetch(REVIEW_TOKEN_PATH)
      .then((r) => r.json() as Promise<{ token: string }>)
      .then((j) => j.token);
    return token;
  };

  async function api<T>(path: string, init?: RequestInit): Promise<T> {
    const write = init?.method !== undefined && init.method !== 'GET';
    const res = await fetch(path, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(write ? { [REVIEW_TOKEN_HEADER]: await getToken() } : {}),
      },
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }

  function flash(message: string) {
    toast = message;
    render();
    setTimeout(() => {
      toast = '';
      render();
    }, 4000);
  }

  function render() {
    layer.replaceChildren();

    const pill = h('button', `pill${enabled ? ' on' : ''}`);
    pill.textContent = enabled
      ? `Comment mode on (${comments.filter((c) => c.status !== 'resolved').length})`
      : 'Comment';
    pill.title = 'Toggle review mode (Cmd+Shift+/)';
    pill.onclick = () => setEnabled(!enabled);
    layer.append(pill);

    if (toast) layer.append(h('div', 'toast', toast));
    if (!enabled) return;

    const panel = h('div', 'panel');
    const head = h('div', 'head');
    head.append(h('b', undefined, 'Review mode'));
    const pinBtn = h('button', `small${pin ? ' active' : ''}`, 'Pin');
    pinBtn.title = 'Click elements to comment (or hold Alt)';
    pinBtn.onclick = () => {
      pin = !pin;
      render();
    };
    const resolvedBtn = h(
      'button',
      `small${showResolved ? ' active' : ''}`,
      'Resolved'
    );
    resolvedBtn.title = 'Show resolved comments';
    resolvedBtn.onclick = () => {
      showResolved = !showResolved;
      render();
    };
    head.append(resolvedBtn, pinBtn);
    panel.append(head);
    const list = h('div', 'list');
    if (visibleComments().length === 0) {
      list.append(
        h('div', 'hint', 'Hold Alt and click anything, or press Pin.')
      );
    }
    visibleComments().forEach((c) => {
      const item = h('div', 'item');
      const top = h('div');
      top.append(
        h('span', 'num', String(comments.indexOf(c) + 1)),
        document.createTextNode(c.elementTag)
      );
      item.append(top);
      if (editingId === c.id) {
        const ta = h('textarea');
        ta.value = c.text;
        const save = h('button', 'small', 'Save');
        save.onclick = () =>
          fireAndForget(patch(c.id, { text: ta.value }), 'review-ui');
        const cancel = h('button', 'small', 'Cancel');
        cancel.onclick = () => {
          editingId = null;
          render();
        };
        const row = h('div', 'row');
        row.append(save, cancel);
        item.append(ta, row);
      } else {
        item.append(h('div', undefined, c.text), h('div', 'route', c.route));
        const row = h('div', 'row');
        const edit = h('button', 'small', 'Edit');
        edit.onclick = () => {
          editingId = c.id;
          render();
        };
        const resolve = h(
          'button',
          'small',
          c.status === 'resolved' ? 'Reopen' : 'Resolve'
        );
        resolve.onclick = () =>
          fireAndForget(
            patch(c.id, {
              status: c.status === 'resolved' ? 'open' : 'resolved',
            }),
            'review-ui'
          );
        const del = h('button', 'small', 'Delete');
        del.onclick = () => fireAndForget(remove(c.id), 'review-ui');
        row.append(edit, resolve, del);
        item.append(row);
      }
      list.append(item);
    });
    panel.append(list);
    layer.append(panel);

    renderDots();
    if (hovered && picking() && !draft) {
      const r = hovered.getBoundingClientRect();
      const o = h('div', 'outline');
      o.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`;
      layer.append(o);
    }
    if (draft) renderComposer(draft);
  }

  function currentRoute() {
    return `${location.pathname}${location.search}${location.hash}`;
  }

  function renderDots() {
    layer.querySelectorAll('.dot').forEach((d) => {
      d.remove();
    });
    visibleComments().forEach((c) => {
      if (c.route !== currentRoute()) return;
      let target: Element | null = null;
      try {
        target = document.querySelector(c.selector);
      } catch {
        target = null;
      }
      if (!target) return;
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const dot = h('div', 'dot', String(comments.indexOf(c) + 1));
      dot.style.left = `${r.x}px`;
      dot.style.top = `${r.y}px`;
      dot.title = c.text;
      dot.onclick = () => {
        editingId = c.id;
        render();
      };
      layer.append(dot);
    });
  }

  function renderComposer(d: Draft) {
    const box = h('div', 'composer');
    const r = d.el.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.x), window.innerWidth - 296);
    const top = Math.min(r.bottom + 8, window.innerHeight - 150);
    box.style.left = `${left}px`;
    box.style.top = `${Math.max(8, top)}px`;
    const ta = h('textarea');
    ta.value = composerText;
    composerText = '';
    ta.placeholder = 'What should change here?';
    ta.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void save(ta.value);
      } else if (e.key === 'Escape') {
        draft = null;
        render();
      }
    };
    ta.onkeyup = (e) => e.stopPropagation();
    box.append(
      ta,
      h('div', 'hint', 'Enter to save · Shift+Enter newline · Esc cancel')
    );
    layer.append(box);
    queueMicrotask(() => ta.focus());
  }

  async function save(text: string) {
    const d = draft;
    if (!d || !text.trim()) return;
    draft = null;
    render();
    const png = await d.shot;
    if (!png) {
      // No PNG, no comment: keep the draft so Enter retries the capture.
      draft = {
        ...d,
        shot: captureWithOutline(d.el, comments.length + 1).catch(() => null),
      };
      composerText = text;
      flash('Screenshot failed, press Enter to retry');
      return;
    }
    const body: ReviewCommentInput = {
      ...d.info,
      text: text.trim(),
      createdAt: new Date().toISOString(),
      png,
    };
    try {
      const saved = await api<ReviewComment>(REVIEW_COMMENT_PATH, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      comments = [...comments, saved];
    } catch (error) {
      flash(`Save failed: ${String(error).slice(0, 120)}`);
    }
    render();
  }

  async function patch(
    id: string,
    body: { text?: string; status?: 'open' | 'resolved' }
  ) {
    try {
      const updated = await api<ReviewComment>(`${REVIEW_COMMENT_PATH}/${id}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      comments = comments.map((c) => (c.id === id ? updated : c));
      editingId = null;
    } catch (error) {
      flash(`Update failed: ${String(error).slice(0, 120)}`);
    }
    render();
  }

  async function remove(id: string) {
    try {
      await api(`${REVIEW_COMMENT_PATH}/${id}`, { method: 'DELETE' });
      comments = comments.filter((c) => c.id !== id);
    } catch (error) {
      flash(`Delete failed: ${String(error).slice(0, 120)}`);
    }
    render();
  }

  function setEnabled(next: boolean) {
    enabled = next;
    draft = null;
    hovered = null;
    render();
  }

  function beginDraft(el: Element) {
    const info = describeElement(el);
    const number = comments.length + 1;
    draft = {
      el,
      info,
      shot: captureWithOutline(el, number).catch(() => null),
    };
    render();
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Alt' && !altHeld) {
      altHeld = true;
      if (enabled) render();
    }
    // Cmd+Shift+/ is unbound in the app (Cmd+Shift+C is Copy link, so not that).
    if (e.metaKey && e.shiftKey && !e.altKey && e.code === 'Slash') {
      e.preventDefault();
      e.stopImmediatePropagation();
      setEnabled(!enabled);
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === 'Alt') {
      altHeld = false;
      hovered = null;
      render();
    }
  };
  const onBlur = () => {
    altHeld = false;
  };
  const onMove = (e: MouseEvent) => {
    if (!picking() || inHost(e) || draft) return;
    const el = e.target as Element;
    if (el !== hovered) {
      hovered = el;
      render();
    }
  };
  const swallow = (e: Event) => {
    if (!picking() || inHost(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onClick = (e: MouseEvent) => {
    if (!picking() || inHost(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    beginDraft(e.target as Element);
  };
  const tick = setInterval(() => {
    if (enabled && !draft) renderDots();
  }, 400);

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);
  window.addEventListener('mousemove', onMove, true);
  window.addEventListener('click', onClick, true);
  for (const type of SWALLOWED_MOUSE_EVENTS) {
    window.addEventListener(type, swallow, true);
  }
  window.addEventListener('resize', render);

  api<ReviewComment[]>(REVIEW_COMMENTS_PATH)
    .then((all) => {
      comments = all;
      render();
    })
    .catch(() => {
      // Endpoint missing (not the vite dev server): keep the pill, saves will report the error.
    });
  render();

  return () => {
    clearInterval(tick);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('mousemove', onMove, true);
    window.removeEventListener('click', onClick, true);
    for (const type of SWALLOWED_MOUSE_EVENTS) {
      window.removeEventListener(type, swallow, true);
    }
    window.removeEventListener('resize', render);
    host.remove();
  };
}
