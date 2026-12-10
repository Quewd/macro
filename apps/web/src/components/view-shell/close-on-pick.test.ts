/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeOnPick } from './close-on-pick';

/** An Agents-style list: a row div with a main button and a menu button. */
function agents() {
  const container = document.createElement('div');
  container.innerHTML = `
    <input aria-label="Search" />
    <button type="button" data-filter>Filter</button>
    <div data-view-sidebar-item data-row="a">
      <button type="button" data-main="a" aria-current="page">Inbox</button>
      <button type="button" data-menu="a" aria-haspopup="menu">More</button>
    </div>
    <div data-view-sidebar-item data-row="b">
      <button type="button" data-main="b">Setup test</button>
      <button type="button" data-menu="b" aria-haspopup="menu">More</button>
    </div>`;
  document.body.append(container);
  return container;
}

/** A Channels-style rail: treeitem rows that carry aria-current themselves. */
function channels() {
  const container = document.createElement('div');
  container.innerHTML = `
    <div role="tree" data-scroller>
      <div role="treeitem" data-channel="general" aria-current="page">general</div>
      <div role="treeitem" data-channel="random">random</div>
    </div>`;
  document.body.append(container);
  return container;
}

const press = (element: Element) => {
  element.dispatchEvent(
    new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 })
  );
  element.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, button: 0 })
  );
  element.dispatchEvent(
    new MouseEvent('click', { bubbles: true, button: 0, detail: 1 })
  );
};
const select = (container: HTMLElement, selector: string) => {
  for (const element of container.querySelectorAll('[aria-current]'))
    element.removeAttribute('aria-current');
  container.querySelector(selector)?.setAttribute('aria-current', 'page');
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const phone = () => true;

afterEach(() => {
  document.body.replaceChildren();
});

describe('closeOnPick', () => {
  it('closes when the pressed row becomes current (selected on mousedown)', async () => {
    const container = agents();
    const close = vi.fn();
    closeOnPick(container, close, phone);
    const main = container.querySelector('[data-main="b"]')!;
    main.addEventListener('mousedown', () =>
      select(container, '[data-main="b"]')
    );
    press(main);
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes when the pressed row becomes current after navigation settles', async () => {
    const container = agents();
    const close = vi.fn();
    closeOnPick(container, close, phone);
    press(container.querySelector('[data-main="b"]')!);
    await settle();
    expect(close).not.toHaveBeenCalled();
    select(container, '[data-main="b"]');
    await settle();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes when the current row is picked again, Agents row or channel', () => {
    for (const [build, selector] of [
      [agents, '[data-main="a"]'],
      [channels, '[data-channel="general"]'],
    ] as const) {
      const container = build();
      const close = vi.fn();
      closeOnPick(container, close, phone);
      press(container.querySelector(selector)!);
      expect(close).toHaveBeenCalledTimes(1);
    }
  });

  it("stays open for filters and the current row's own menu", async () => {
    const container = agents();
    const close = vi.fn();
    closeOnPick(container, close, phone);
    press(container.querySelector('[data-filter]')!);
    press(container.querySelector('[data-menu="a"]')!);
    await settle();
    expect(close).not.toHaveBeenCalled();
  });

  it('stays open when another row becomes current but a different one was pressed', async () => {
    const container = agents();
    const close = vi.fn();
    closeOnPick(container, close, phone);
    press(container.querySelector('[data-menu="b"]')!);
    // The current chat's row remounts (a section re-renders) meanwhile.
    container.querySelector('[data-main="a"]')!.remove();
    const again = document.createElement('button');
    again.setAttribute('aria-current', 'page');
    container.querySelector('[data-row="a"]')!.prepend(again);
    await settle();
    expect(close).not.toHaveBeenCalled();
  });

  it('stays open while typing in search re-adds the current chat', async () => {
    const container = agents();
    const close = vi.fn();
    closeOnPick(container, close, phone);
    const search = container.querySelector('input')!;
    press(search);
    search.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'a' })
    );
    const row = container.querySelector('[data-row="a"]')!;
    row.remove();
    await settle();
    search.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Backspace' })
    );
    container.append(row.cloneNode(true));
    await settle();
    expect(close).not.toHaveBeenCalled();
  });

  it('stays open when scrolling a virtualized rail remounts the current channel', async () => {
    const container = channels();
    const close = vi.fn();
    closeOnPick(container, close, phone);
    const random = container.querySelector('[data-channel="random"]')!;
    random.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 })
    );
    container
      .querySelector('[data-scroller]')!
      .dispatchEvent(new Event('scroll'));
    const general = container.querySelector('[data-channel="general"]')!;
    general.remove();
    container
      .querySelector('[data-scroller]')!
      .prepend(general.cloneNode(true));
    await settle();
    expect(close).not.toHaveBeenCalled();
  });

  it('a touch that turns into a scroll does not pick the row under it', async () => {
    const container = channels();
    const close = vi.fn();
    closeOnPick(container, close, phone);
    const random = container.querySelector('[data-channel="random"]')!;
    random.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 })
    );
    random.dispatchEvent(
      new MouseEvent('pointermove', { bubbles: true, clientX: 10, clientY: 60 })
    );
    select(container, '[data-channel="random"]');
    await settle();
    expect(close).not.toHaveBeenCalled();
  });

  it('does nothing wider than a phone', async () => {
    const container = agents();
    const close = vi.fn();
    closeOnPick(container, close, () => false);
    press(container.querySelector('[data-main="a"]')!);
    const main = container.querySelector('[data-main="b"]')!;
    press(main);
    select(container, '[data-main="b"]');
    await settle();
    expect(close).not.toHaveBeenCalled();
  });

  it('stops watching once disposed', async () => {
    const container = agents();
    const close = vi.fn();
    const dispose = closeOnPick(container, close, phone);
    dispose();
    press(container.querySelector('[data-main="a"]')!);
    await settle();
    expect(close).not.toHaveBeenCalled();
  });
});
