import { describe, expect, it } from 'vitest';
import {
  addressForSideView,
  batchAddressWrites,
  sideViewFromAddress,
} from './side-view-address';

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

describe('batchAddressWrites', () => {
  it('writes two fields changed in the same tick as one history step', async () => {
    const writes: Array<Record<string, string>> = [];
    const write = batchAddressWrites<{ imported: string; view: string }>(
      (patch) => writes.push(patch as Record<string, string>)
    );
    write({ imported: '' });
    write({ view: 'media' });
    await Promise.resolve();
    expect(writes).toEqual([{ imported: '', view: 'media' }]);
  });

  it('writes again for a change in a later tick', async () => {
    const writes: Array<Record<string, string>> = [];
    const write = batchAddressWrites<{ view: string }>((patch) =>
      writes.push(patch as Record<string, string>)
    );
    write({ view: 'media' });
    await Promise.resolve();
    write({ view: '' });
    await Promise.resolve();
    expect(writes).toEqual([{ view: 'media' }, { view: '' }]);
  });
});
