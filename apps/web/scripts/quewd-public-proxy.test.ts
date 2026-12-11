import { describe, expect, it } from 'vitest';
import { decidePublicProxy } from './quewd-public-proxy';

describe('quewd public proxy', () => {
  it('passes every request outside its prefix to the app', () => {
    expect(decidePublicProxy('/app/explore', 'GET')).toEqual({ kind: 'pass' });
    expect(decidePublicProxy(undefined, 'GET')).toEqual({ kind: 'pass' });
  });

  it('forwards a GET of an allow-listed path with its query to quewd.com', () => {
    expect(
      decidePublicProxy('/__quewd_public/api/commerce/portfolio?x=1', 'GET')
    ).toEqual({
      kind: 'forward',
      upstream: 'https://quewd.com/api/commerce/portfolio?x=1',
    });
  });

  it('refuses writes and every other path, including escapes to another host', () => {
    expect(
      decidePublicProxy('/__quewd_public/api/commerce/catalog', 'POST')
    ).toEqual({ kind: 'refuse', status: 405 });
    for (const url of [
      '/__quewd_public/api/commerce/catalog/media',
      '/__quewd_public/api/auth/session',
      '/__quewd_public//evil.example/api/commerce/catalog',
      '/__quewd_public/api/commerce/../../api/auth/session',
    ])
      expect(decidePublicProxy(url, 'GET'), url).toEqual({
        kind: 'refuse',
        status: 404,
      });
  });
});
