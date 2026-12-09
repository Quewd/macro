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
  it('draws one dash per message; prompts longer, the current one blue', () => {
    const view = render(() => (
      <TranscriptMinimap marks={marks} onJump={() => {}} />
    ));
    const dashes = view.container.querySelectorAll('[data-minimap-dash]');
    expect(dashes).toHaveLength(2);
    const [user, agent] = [...dashes].map(
      (dash) => dash.querySelector('span') as HTMLElement
    );
    expect(user?.classList.contains('w-3')).toBe(true);
    expect(agent?.classList.contains('w-2')).toBe(true);
    expect(agent?.classList.contains('bg-accent')).toBe(true);
    expect(user?.classList.contains('bg-accent')).toBe(false);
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
