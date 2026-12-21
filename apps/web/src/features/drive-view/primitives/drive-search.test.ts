import { expect, it } from 'vitest';
import { driveSearch } from './drive-search';

const options = { defaults: driveSearch.defaults };

it('the Projects and Clients lists each have their own address', () => {
  const projects = driveSearch.serialize(
    { ...driveSearch.defaults, root: 'projects' },
    options
  );
  const clients = driveSearch.serialize(
    { ...driveSearch.defaults, root: 'clients' },
    options
  );
  expect(projects).toEqual({ root: ['projects'] });
  expect(clients).toEqual({ root: ['clients'] });
  expect(projects).not.toEqual(clients);
  expect(driveSearch.deserialize(projects ?? {})).toMatchObject({
    root: 'projects',
  });
  expect(driveSearch.deserialize(clients ?? {})).toMatchObject({
    root: 'clients',
  });
  // Old links to the Projects list (`root=files`) still open Projects.
  expect(driveSearch.deserialize({ root: ['files'] })).toMatchObject({
    root: 'projects',
  });
  // The landing is the default: a plain Assets address.
  expect(driveSearch.serialize(driveSearch.defaults, options)).toBeUndefined();
  // An unknown value is ignored, not read as a facet.
  expect(driveSearch.deserialize({ root: ['nope'] })).toEqual({ facets: {} });
});

it('Recordings, Media and the other Assets pages are written to the address', () => {
  const recordings = driveSearch.serialize(
    { ...driveSearch.defaults, view: 'recordings' },
    options
  );
  expect(recordings).toEqual({ view: ['recordings'] });
  expect(driveSearch.deserialize(recordings ?? {})).toMatchObject({
    view: 'recordings',
  });
  // `view` is not a filter.
  expect(driveSearch.deserialize({ view: ['media'] }).facets).toEqual({});
});
