import { afterEach, describe, expect, it } from 'vitest';
import { dismissesDrawer } from './drawer-dismiss';

function pointerOn(target: EventTarget): PointerEvent {
  const event = new Event('pointerdown', { bubbles: true });
  Object.defineProperty(event, 'target', { value: target });
  return event as PointerEvent;
}

function mount(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('a tap outside a drawer', () => {
  it('closes the drawer when it lands on the page behind it', () => {
    const page = mount('<main><button>Behind</button></main>');
    expect(dismissesDrawer(pointerOn(page.querySelector('button')!))).toBe(
      true
    );
  });

  it('keeps the drawer when it lands inside a dialog the drawer opened', () => {
    const dialog = mount(
      '<div role="dialog"><button>Upload files</button></div>'
    );
    expect(dismissesDrawer(pointerOn(dialog.querySelector('button')!))).toBe(
      false
    );
  });

  it('keeps the drawer when it lands inside a sheet opened over it', () => {
    const sheet = mount(
      '<div role="dialog" data-corvu-drawer-content><button>Row</button></div>'
    );
    expect(dismissesDrawer(pointerOn(sheet.querySelector('button')!))).toBe(
      false
    );
  });

  it('leaves a menu backdrop tap to the menu', () => {
    expect(dismissesDrawer(pointerOn(document.documentElement))).toBe(false);
  });
});
