import { cleanup, render } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { MobileCreateButton } from './MobileCreateButton';
import { MobileCreateMenu } from './MobileCreateMenu';

afterEach(cleanup);

/** Classes that give an element a surface of its own (fill, rim, glass). */
const PAINTS =
  /^(island|glass|quewd-glass-blue|bg-(?!transparent)\S+|border(?!-0)\S*|shadow-\S+)$/;
/** A corner class, under any variant (`touch:rounded-full`). */
const CORNER = /(?:^|:)!?rounded(?:-[a-z]+)*!?$/;

/** The corner each painted layer of a "+ New" tree draws. */
function paintedCorners(root: Element): string[] {
  const corners: string[] = [];
  for (const el of [root, ...root.querySelectorAll('*')]) {
    const classes = [...el.classList];
    if (!classes.some((c) => PAINTS.test(c))) continue;
    const corner = classes
      .filter((c) => CORNER.test(c))
      .sort()
      .join(' ');
    corners.push(corner || '(none)');
  }
  return corners;
}

// A pressed button shrinks; a painted wrapper around it then shows as a
// second outline (the 3x crops in 08_DOCS/proof/new-button-shape). So the
// button is the only layer that paints, and it uses the control corner.
it('+ New is one shape: one painted layer, with the control corner', () => {
  const button = render(() => (
    <MobileCreateButton label="New" onClick={() => {}} />
  )).container;
  const menu = render(() => (
    <MobileCreateMenu
      items={[{ label: 'Task', icon: () => null, onSelect: () => {} }]}
    />
  )).container;
  for (const tree of [button, menu]) {
    const corners = paintedCorners(tree);
    expect(corners).toEqual(['rounded-control']);
  }
});
