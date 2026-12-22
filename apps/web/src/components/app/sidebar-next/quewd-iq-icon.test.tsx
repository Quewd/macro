import { cleanup, render } from '@solidjs/testing-library';
import { afterEach, expect, it } from 'vitest';
import { IQCharacterOutlineIcon, IQOutlineIcon } from './quewd-icons';

afterEach(cleanup);

it('draws the outline of the character that was picked', () => {
  const orb = render(() => <IQCharacterOutlineIcon character="orb" />);
  expect(orb.container.querySelector('svg[data-iq-icon="orb"]')).not.toBeNull();
  const floater = render(() => <IQCharacterOutlineIcon character="floater" />);
  expect(
    floater.container.querySelector('svg[data-iq-icon="floater"]')
  ).not.toBeNull();
});

it('draws the Orb, the default iQ, when nobody is signed in', () => {
  const view = render(() => <IQOutlineIcon />);
  expect(
    view.container.querySelector('svg[data-iq-icon="orb"]')
  ).not.toBeNull();
});
