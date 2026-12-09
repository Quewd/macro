import { describe, expect, it } from 'vitest';
import { localStorageUrlForPage } from './localStorageUrl';

const LOCAL = { sameOriginBackend: true, pageOrigin: 'http://localhost:3009' };
const SIGNED =
  'https://localhost:8090/local-storage/doc-storage/macro%7Cu/doc/52?x-id=PutObject&X-Amz-Signature=abc';

describe('localStorageUrlForPage', () => {
  it('moves a local-stack storage URL onto the page origin, keeping path and query', () => {
    expect(localStorageUrlForPage(SIGNED, LOCAL)).toBe(
      'http://localhost:3009/local-storage/doc-storage/macro%7Cu/doc/52?x-id=PutObject&X-Amz-Signature=abc'
    );
  });

  it('changes nothing without a same-origin local backend', () => {
    expect(
      localStorageUrlForPage(SIGNED, { ...LOCAL, sameOriginBackend: false })
    ).toBe(SIGNED);
  });

  it('changes nothing for real storage, other paths, or the page origin itself', () => {
    const s3 =
      'https://doc-storage.s3.us-east-1.amazonaws.com/local-storage/x?X-Amz-Signature=abc';
    expect(localStorageUrlForPage(s3, LOCAL)).toBe(s3);
    const other = 'https://localhost:8090/dss/documents';
    expect(localStorageUrlForPage(other, LOCAL)).toBe(other);
    const same = 'http://localhost:3009/local-storage/doc-storage/k';
    expect(localStorageUrlForPage(same, LOCAL)).toBe(same);
    expect(localStorageUrlForPage('not a url', LOCAL)).toBe('not a url');
    const remote = 'https://storage.example/local-storage/doc-storage/k';
    expect(localStorageUrlForPage(remote, LOCAL)).toBe(remote);
  });

  it('treats every 127.x address as loopback', () => {
    expect(
      localStorageUrlForPage(
        'http://127.0.0.2:8090/local-storage/b/k?q=1',
        LOCAL
      )
    ).toBe('http://localhost:3009/local-storage/b/k?q=1');
  });
});
