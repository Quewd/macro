import { render } from '@solidjs/testing-library';
import { expect, it } from 'vitest';
import { QuewdExploreIcon, QuewdExploreOutlineIcon } from './quewd-icons';

const planetClass = (Icon: typeof QuewdExploreIcon) => {
  const { container, unmount } = render(() => <Icon class="size-5" />);
  const value = container.querySelector('svg')!.getAttribute('class');
  unmount();
  return value;
};

// Eric: "a WHITE PLANET icon".
it('draws Explore as a white planet at rest', () => {
  expect(planetClass(QuewdExploreOutlineIcon)).toContain('text-[white]');
});

// Eric: the planet must turn blue when selected, "matching the rest".
it("takes the rail's selected colour when selected", () => {
  const value = planetClass(QuewdExploreIcon);
  expect(value).toContain('size-5');
  expect(value).not.toContain('text-[white]');
});
