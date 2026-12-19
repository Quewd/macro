// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const { openYap } = vi.hoisted(() => ({ openYap: vi.fn() }));
vi.mock('../primitives/yap-store', () => ({ openYap }));

import { yapMessage, yapThread } from './actions';

afterEach(() => {
  document.body.innerHTML = '';
  openYap.mockClear();
});

const PAGE = `<div style="overflow-y:auto">
  <div data-yap-row data-message-id="m1" data-yap-author="Todd">Todd Need 4 cuts by Friday.</div>
  <div data-yap-row data-message-id="m2" data-yap-author="Eric">Eric Budget $1,500.</div>
</div>`;

describe('message actions', () => {
  it('Yap on a message sends that message with its author', () => {
    document.body.innerHTML = PAGE;
    yapMessage('m1');
    expect(openYap).toHaveBeenCalledWith('Todd: Need 4 cuts by Friday.', 1);
  });

  it('Yap thread sends every row of the scroller', () => {
    document.body.innerHTML = PAGE;
    yapThread('m2');
    expect(openYap).toHaveBeenCalledWith(
      'Todd: Need 4 cuts by Friday.\nEric: Budget $1,500.',
      2
    );
  });

  it('does nothing for a message that is not on the page', () => {
    document.body.innerHTML = PAGE;
    yapMessage('nope');
    expect(openYap).not.toHaveBeenCalled();
  });
});
