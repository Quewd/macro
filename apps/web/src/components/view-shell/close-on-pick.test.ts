/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeOnPick } from './close-on-pick';

function panel() {
  const container = document.createElement('div');
  container.innerHTML = `
    <button type="button" data-row="a" aria-current="page">Inbox</button>
    <div data-row="b"><button type="button" data-main="b">Setup test</button>
      <button type="button" data-menu="b">More</button></div>
    <button type="button" data-filter>Filter</button>`;
  document.body.append(container);
  return container;
}
const press = (element: Element) => {
  element.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, button: 0 })
  );
  element.dispatchEvent(
    new MouseEvent('click', { bubbles: true, button: 0, detail: 1 })
  );
};
const select = (container: HTMLElement, row: string) => {
  for (const element of container.querySelectorAll('[aria-current]'))
    element.removeAttribute('aria-current');
  container
    .querySelector(`[data-main="${row}"]`)
    ?.setAttribute('aria-current', 'page');
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.replaceChildren();
});

describe('closeOnPick', () => {
  it('closes when a press makes another row current (selected on mousedown)', async () => {
    const container = panel();
    const close = vi.fn();
    closeOnPick(container, close);
    const main = container.querySelector('[data-main="b"]')!;
    main.addEventListener('mousedown', () => select(container, 'b'));
    press(main);
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes when the selection lands after navigation', async () => {
    const container = panel();
    const close = vi.fn();
    closeOnPick(container, close);
    press(container.querySelector('[data-main="b"]')!);
    await settle();
    expect(close).not.toHaveBeenCalled();
    select(container, 'b');
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes when the current row is picked again', () => {
    const container = panel();
    const close = vi.fn();
    closeOnPick(container, close);
    press(container.querySelector('[data-row="a"]')!);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('stays open for filters and row menus, and for selection nobody pressed', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const container = panel();
      const close = vi.fn();
      closeOnPick(container, close);
      press(container.querySelector('[data-filter]')!);
      press(container.querySelector('[data-menu="b"]')!);
      await settle();
      vi.advanceTimersByTime(5000);
      select(container, 'b');
      await settle();
      expect(close).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops watching once disposed', async () => {
    const container = panel();
    const close = vi.fn();
    const dispose = closeOnPick(container, close);
    dispose();
    press(container.querySelector('[data-row="a"]')!);
    await settle();
    expect(close).not.toHaveBeenCalled();
  });
});
