import { expect, it } from 'vitest';
import { driveSearch } from './drive-search';

const options = { defaults: driveSearch.defaults };

it('the Projects folder list is written to the address and read back', () => {
  const files = driveSearch.serialize(
    { ...driveSearch.defaults, root: 'files' },
    options
  );
  expect(files).toEqual({ root: ['files'] });
  expect(driveSearch.deserialize(files ?? {})).toMatchObject({
    root: 'files',
  });
  // The landing is the default: a plain Assets address.
  expect(driveSearch.serialize(driveSearch.defaults, options)).toBeUndefined();
  // An unknown value is ignored, not read as a facet.
  expect(driveSearch.deserialize({ root: ['nope'] })).toEqual({ facets: {} });
});
