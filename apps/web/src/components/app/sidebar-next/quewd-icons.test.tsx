import { render } from '@solidjs/testing-library';
import { expect, it } from 'vitest';
import { QuewdExploreIcon, QuewdExploreOutlineIcon } from './quewd-icons';

// Eric: "a WHITE PLANET icon". White at rest and filled white when selected,
// whatever colour the button around it takes.
it('draws Explore as a white planet, outline at rest and filled when selected', () => {
  for (const Icon of [QuewdExploreOutlineIcon, QuewdExploreIcon]) {
    const { container, unmount } = render(() => (
      <span class="text-accent">
        <Icon class="size-5" />
      </span>
    ));
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('class')).toContain('text-[white]');
    expect(svg.getAttribute('class')).toContain('size-5');
    unmount();
  }
});
