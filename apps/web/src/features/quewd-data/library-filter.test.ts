import { describe, expect, it } from 'vitest';
import type { QuewdSearchHit } from './drive-api';
import { libraryTypeFor, passesLibraryFacets } from './library-filter';

const NOW = new Date('2026-12-20T12:00:00Z');

const file = (name: string, createdAt?: string): QuewdSearchHit => ({
  quewdId: name,
  kind: 'file',
  metadata: { name, ...(createdAt ? { createdAt } : {}) },
});

const folder: QuewdSearchHit = {
  quewdId: 'clients',
  kind: 'folder',
  metadata: { name: 'Clients' },
};

describe('libraryTypeFor', () => {
  it('narrows to the one library kind the Type choices share', () => {
    expect(libraryTypeFor(['file-video'])).toBe('video');
    expect(libraryTypeFor(['file-pdf', 'file-docx'])).toBe('document');
  });

  it('does not narrow with no choice or choices across kinds', () => {
    expect(libraryTypeFor(undefined)).toBeUndefined();
    expect(libraryTypeFor([])).toBeUndefined();
    expect(libraryTypeFor(['file-video', 'file-image'])).toBeUndefined();
    expect(libraryTypeFor(['database'])).toBeUndefined();
  });
});

describe('passesLibraryFacets', () => {
  it('passes everything with no filter', () => {
    expect(passesLibraryFacets(file('a.mp4'), {}, NOW)).toBe(true);
    expect(passesLibraryFacets(folder, {}, NOW)).toBe(true);
  });

  it('keeps only the chosen types, and leaves folders out', () => {
    const videos = { type: ['file-video'] };
    expect(passesLibraryFacets(file('a.mp4'), videos, NOW)).toBe(true);
    expect(passesLibraryFacets(file('b.png'), videos, NOW)).toBe(false);
    expect(passesLibraryFacets(folder, videos, NOW)).toBe(false);
    const either = { type: ['file-video', 'file-image'] };
    expect(passesLibraryFacets(file('b.png'), either, NOW)).toBe(true);
  });

  it('keeps only items in the chosen Modified range', () => {
    const week = { modified: ['last-7-days'] };
    expect(
      passesLibraryFacets(file('new.mp4', '2026-12-18T09:00:00Z'), week, NOW)
    ).toBe(true);
    expect(
      passesLibraryFacets(file('old.mp4', '2026-10-01T09:00:00Z'), week, NOW)
    ).toBe(false);
    expect(passesLibraryFacets(file('undated.mp4'), week, NOW)).toBe(false);
  });
});
