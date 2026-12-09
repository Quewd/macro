import { render } from '@solidjs/testing-library';
import { describe, expect, it } from 'vitest';
import { SWIRL_OFFSETS_MS, SWIRL_ROWS, WorkingDots } from './WorkingDots';

describe('WorkingDots', () => {
  it('draws the swirl as a 5×5 dot matrix with no badge dot', () => {
    expect(SWIRL_ROWS).toEqual(['...#.', '.#..#', '#.#.#', '#...#', '.###.']);
    // The badge would sit past the ring at the bottom right; that cell is empty.
    expect(SWIRL_ROWS[4]?.[4]).toBe('.');
  });

  it('renders one twinkling dot per swirl cell at the old 13px size', () => {
    const { container } = render(() => <WorkingDots />);
    const loader = container.querySelector('[data-quewd-swirl-loader]');
    expect(loader?.classList.contains('size-[13px]')).toBe(true);
    expect(loader?.classList.contains('agent-working-twirl')).toBe(true);
    const dots = container.querySelectorAll('.agent-working-dot');
    expect(dots.length).toBe(SWIRL_ROWS.join('').split('#').length - 1);
    expect(loader?.children.length).toBe(25);
  });

  it('gives every dot its own start in the cycle', () => {
    const offsets = SWIRL_OFFSETS_MS.filter((o) => o !== null);
    expect(new Set(offsets).size).toBe(offsets.length);
  });
});
