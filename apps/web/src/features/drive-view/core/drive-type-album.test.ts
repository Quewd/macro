import { expect, it } from 'vitest';
import { driveTypeAlbum } from './drive-type-album';

const base = {
  location: { kind: 'tab', tab: 'owned' },
  search: '',
  scope: 'default',
  facets: { type: ['file-image'] },
} as never;
const make = (over: Record<string, unknown>) =>
  ({ ...(base as object), ...over }) as never;

it('is the album only for a bare single Type filter on My files', () => {
  expect(driveTypeAlbum(base)).toBe('images');
  expect(driveTypeAlbum(make({ facets: { type: ['file-audio'] } }))).toBe(
    'audio'
  );
  expect(driveTypeAlbum(make({ facets: { type: ['file-text'] } }))).toBe(
    'text'
  );
});

it('hides imported files for any other filter, search, second type, folder or tab', () => {
  expect(driveTypeAlbum(make({ search: 'beach' }))).toBeUndefined();
  expect(driveTypeAlbum(make({ scope: 'attachments' }))).toBeUndefined();
  expect(driveTypeAlbum(make({ scope: 'all' }))).toBeUndefined();
  expect(
    driveTypeAlbum(
      make({ facets: { type: ['file-image'], 'created-by': ['u1'] } })
    )
  ).toBeUndefined();
  expect(
    driveTypeAlbum(make({ facets: { type: ['file-image', 'file-video'] } }))
  ).toBeUndefined();
  expect(
    driveTypeAlbum(make({ facets: { type: ['file-pdf'] } }))
  ).toBeUndefined();
  expect(
    driveTypeAlbum(make({ location: { kind: 'tab', tab: 'shared' } }))
  ).toBeUndefined();
  expect(
    driveTypeAlbum(make({ location: { kind: 'folder', id: 'f' } }))
  ).toBeUndefined();
  expect(
    driveTypeAlbum(make({ facets: { type: [], tags: ['x'] } }))
  ).toBeUndefined();
});
