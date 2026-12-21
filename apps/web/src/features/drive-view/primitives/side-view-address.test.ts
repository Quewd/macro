import { expect, it } from 'vitest';
import { addressForSideView, sideViewFromAddress } from './side-view-address';

it('each Assets page has an address of its own and reads back to the same page', () => {
  for (const view of [
    'recordings',
    'media',
    'sounds',
    'luts',
    'overlays',
    'transitions',
  ] as const) {
    expect(addressForSideView(view)).toBe(view);
    expect(sideViewFromAddress(addressForSideView(view))).toBe(view);
  }
});

it('the folder view and imported folders hold no page address', () => {
  expect(addressForSideView(undefined)).toBe('');
  // An imported folder is addressed by `imported`, not `view`.
  expect(addressForSideView('quewd-folder')).toBe('');
  expect(sideViewFromAddress('')).toBeUndefined();
  expect(sideViewFromAddress('quewd-folder')).toBeUndefined();
  expect(sideViewFromAddress('nope')).toBeUndefined();
});
