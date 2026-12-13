/**
 * @vitest-environment jsdom
 */
import { fireEvent, render } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';
import type { MinimapMark } from '../core/transcript-minimap';
import { TranscriptMinimap } from './TranscriptMinimap';

const marks: MinimapMark[] = [
  { id: 'a', kind: 'user', label: 'Fix the flaky login test', active: false },
  { id: 'b', kind: 'agent', label: 'Done.', active: true },
];

describe('TranscriptMinimap', () => {
  it('draws one dash per message, the current one blue', () => {
    const view = render(() => (
      <TranscriptMinimap marks={marks} onJump={() => {}} />
    ));
    const dashes = view.container.querySelectorAll('[data-minimap-dash]');
    expect(dashes).toHaveLength(2);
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
    expect(widths()).toEqual([...atRest].reverse());
    fireEvent.pointerLeave(
      view.container.querySelector('[data-transcript-minimap]') as Element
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

  it('stays out of the way for a one-message chat', () => {
    const view = render(() => (
      <TranscriptMinimap marks={marks.slice(0, 1)} onJump={() => {}} />
    ));
    expect(view.container.querySelector('[data-minimap-dash]')).toBeNull();
  });
});
