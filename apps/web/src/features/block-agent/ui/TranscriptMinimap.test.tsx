/**
 * @vitest-environment jsdom
 */
import { fireEvent, render } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';
import type { MinimapMark } from '../core/transcript-minimap';
import { TranscriptMinimap } from './TranscriptMinimap';

const marks: MinimapMark[] = [
  { id: 'a', kind: 'user', label: 'Fix the flaky login test', active: false },
  { id: 'b', kind: 'user', label: 'Now ship it', active: true },
  { id: 'c', kind: 'user', label: 'And the docs', active: false },
];

describe('TranscriptMinimap', () => {
  it('draws one dash per message, the current one blue', () => {
    const view = render(() => (
      <TranscriptMinimap marks={marks} onJump={() => {}} />
    ));
    const dashes = view.container.querySelectorAll('[data-minimap-dash]');
    expect(dashes).toHaveLength(3);
    const [user, agent] = [...dashes].map(
      (dash) => dash.querySelector('span') as HTMLElement
    );
    expect(agent?.classList.contains('bg-accent')).toBe(true);
    expect(user?.classList.contains('bg-accent')).toBe(false);
  });

  it('swells under the pointer and settles back when it leaves', () => {
    const view = render(() => (
      <TranscriptMinimap marks={marks} onJump={() => {}} />
    ));
    const widths = () =>
      [...view.container.querySelectorAll('[data-minimap-dash] span')].map(
        (dash) => (dash as HTMLElement).style.width
      );
    const atRest = widths();
    const first = view.container.querySelector('[data-minimap-dash]');
    fireEvent.pointerEnter(first as Element);
    expect(Number.parseFloat(widths()[0] ?? '0')).toBeGreaterThan(
      Number.parseFloat(atRest[0] ?? '0')
    );
    fireEvent.pointerLeave(
      view.container.querySelector(
        '[data-transcript-minimap-region]'
      ) as Element
    );
    expect(widths()).toEqual(atRest);
  });

  it('names each dash with its first line and jumps there on click', () => {
    const onJump = vi.fn();
    const view = render(() => (
      <TranscriptMinimap marks={marks} onJump={onJump} />
    ));
    const first = view.getByRole('button', {
      name: 'Fix the flaky login test',
    });
    fireEvent.click(first);
    expect(onJump).toHaveBeenCalledWith('a');
  });

  it('opens a list of the prompts when the column is hovered', () => {
    const onJump = vi.fn();
    const view = render(() => (
      <TranscriptMinimap marks={marks} onJump={onJump} />
    ));
    const region = view.container.querySelector(
      '[data-transcript-minimap-region]'
    ) as Element;
    expect(view.container.querySelector('[data-minimap-list]')).toBeNull();
    fireEvent.pointerEnter(region);
    const rows = view.container.querySelectorAll('[data-minimap-row]');
    expect(rows).toHaveLength(3);
    fireEvent.click(rows[2] as Element);
    expect(onJump).toHaveBeenCalledWith('c');
    fireEvent.pointerLeave(region);
    expect(view.container.querySelector('[data-minimap-list]')).toBeNull();
  });

  it('is one tab stop: the current dash, with arrows between dashes', () => {
    const view = render(() => (
      <TranscriptMinimap marks={marks} onJump={() => {}} />
    ));
    const dashes = [
      ...view.container.querySelectorAll<HTMLElement>('[data-minimap-dash]'),
    ];
    expect(dashes.map((dash) => dash.tabIndex)).toEqual([-1, 0, -1]);
    dashes[1]?.focus();
    fireEvent.keyDown(dashes[1] as Element, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(dashes[2]);
    fireEvent.keyDown(dashes[2] as Element, { key: 'Home' });
    expect(document.activeElement).toBe(dashes[0]);
  });

  it('stays out of the way for a chat of one or two turns', () => {
    const view = render(() => (
      <TranscriptMinimap marks={marks.slice(0, 2)} onJump={() => {}} />
    ));
    expect(view.container.querySelector('[data-minimap-dash]')).toBeNull();
  });
});
