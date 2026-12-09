import { afterEach, describe, expect, it } from 'vitest';
import { buildSelector, describeElement } from './element-info';

afterEach(() => {
  document.body.innerHTML = '';
  document.title = '';
});

describe('buildSelector', () => {
  it('resolves back to exactly the element for repeated siblings', () => {
    document.body.innerHTML = `
      <main><div class="row"><button>A</button><button>B</button></div>
      <div class="row"><button>C</button><button>D</button></div></main>`;
    for (const el of Array.from(document.querySelectorAll('button'))) {
      const sel = buildSelector(el);
      expect(document.querySelectorAll(sel)).toHaveLength(1);
      expect(document.querySelector(sel)).toBe(el);
    }
  });

  it('uses a unique id and escapes odd characters', () => {
    document.body.innerHTML = '<div><span id="a:b.c">x</span></div>';
    const el = document.querySelector('span') as Element;
    const sel = buildSelector(el);
    expect(sel).toBe('#a\\:b\\.c');
    expect(document.querySelector(sel)).toBe(el);
  });

  it('prefers data-testid when it is unique', () => {
    document.body.innerHTML =
      '<div><ul><li>1</li><li data-testid="second">2</li></ul></div>';
    const el = document.querySelector('[data-testid]') as Element;
    expect(buildSelector(el)).toBe('li[data-testid="second"]');
  });
});

describe('describeElement', () => {
  it('captures route, title, nearest testid/aria-label and text', () => {
    document.title = 'Inbox';
    document.documentElement.dataset.themeLight = 'false';
    document.body.innerHTML =
      '<section data-testid="panel" aria-label="Panel"><p>  hello\n world </p></section>';
    const info = describeElement(document.querySelector('p') as Element);
    expect(info.route).toBe('/');
    expect(info.pageTitle).toBe('Inbox');
    expect(info.testId).toBe('panel');
    expect(info.ariaLabel).toBe('Panel');
    expect(info.elementText).toBe('hello world');
    expect(info.theme).toBe('dark');
    expect(info.viewport.width).toBeGreaterThan(0);
  });
});
