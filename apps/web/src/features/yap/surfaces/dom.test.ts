// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { selectionToYap, threadToYap } from './dom';

function mount(html: string) {
  document.body.innerHTML = html;
}
afterEach(() => {
  document.body.innerHTML = '';
  getSelection()?.removeAllRanges();
});

const THREAD = `
<div data-yap-surface id="s">
  <div data-yap-row data-yap-author="Todd" id="a">Todd 3:12 PM We need the 4 cuts by Friday at 3 PM.</div>
  <div data-yap-row data-yap-author="Eric" id="b">Eric 3:14 PM Budget is $1,500, no music.<div data-yap-skip>tool: ran query</div></div>
  <div data-yap-row id="c">Cherish will redo onboarding first.</div>
</div>
<p id="outside">Not a conversation, some long text here.</p>`;

function select(from: Node, to: Node, a = 0, b?: number) {
  const range = document.createRange();
  range.setStart(from, a);
  range.setEnd(to, b ?? to.textContent?.length ?? 0);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  return sel;
}

describe('selectionToYap', () => {
  it('a selection inside one row is the selected words, with the author', () => {
    mount(THREAD);
    const text = document.getElementById('a')!.firstChild!;
    const sel = select(text, text, 17, 42);
    const r = selectionToYap(sel);
    expect(r?.rows).toBe(1);
    expect(r?.text.startsWith('Todd: ')).toBe(true);
    expect(r?.text).toContain('4 cuts');
  });

  it('a selection across rows is those rows whole, skipping tool output', () => {
    mount(THREAD);
    const sel = select(
      document.getElementById('a')!.firstChild!,
      document.getElementById('b')!.firstChild!
    );
    const r = selectionToYap(sel);
    expect(r?.rows).toBe(2);
    expect(r?.text).toContain(
      'Todd: 3:12 PM We need the 4 cuts by Friday at 3 PM.'
    );
    expect(r?.text).toContain('$1,500');
    expect(r?.text).not.toContain('tool: ran query');
    expect(r?.text).not.toContain('Cherish');
  });

  it('ignores a selection outside any conversation', () => {
    mount(THREAD);
    const p = document.getElementById('outside')!.firstChild!;
    expect(selectionToYap(select(p, p, 0, 10))).toBeUndefined();
  });
});

describe('email rows', () => {
  it('skip quoted history', () => {
    mount(
      '<div data-yap-surface><div data-yap-row data-yap-email id="e">Todd: Ship it Friday.<blockquote>On Mon Eric wrote: old thing $9</blockquote></div></div>'
    );
    const r = threadToYap(document.getElementById('e')!);
    expect(r?.text).toContain('Ship it Friday');
    expect(r?.text).not.toContain('old thing');
  });
});

describe('threadToYap', () => {
  it('collects every row of the surface', () => {
    mount(THREAD);
    const r = threadToYap(document.getElementById('b')!);
    expect(r?.rows).toBe(3);
    expect(r?.text.split('\n')).toHaveLength(3);
  });
});

describe('message chrome is not read as facts', () => {
  it('drops timestamps, reactions, edited marks and toolbar buttons', () => {
    mount(`<div data-yap-surface>
      <div data-yap-row data-yap-author="Todd">
        <span>Todd</span><time datetime="2026-12-18">3:12 PM</time>
        <p>Ship the 4 cuts Friday.</p>
        <span data-yap-skip>(edited)</span>
        <div data-yap-skip>👍 12</div>
        <div role="toolbar"><button>Reply 2</button></div>
      </div></div>`);
    const thread = threadToYap(
      document.querySelector('[data-yap-row]') as Element
    );
    expect(thread?.text).toBe('Todd: Ship the 4 cuts Friday.');
  });
});

describe('channel sender', () => {
  it('is the author, and its avatar letter is not part of the words', () => {
    mount(`<div data-yap-surface>
      <div data-yap-row><div data-yap-skip>L</div><span data-yap-sender>Todd Lee</span><time>3:12 PM</time><p>Ship by Friday.</p></div></div>`);
    const thread = threadToYap(
      document.querySelector('[data-yap-row]') as Element
    );
    expect(thread?.text).toBe('Todd Lee: Ship by Friday.');
  });
});
