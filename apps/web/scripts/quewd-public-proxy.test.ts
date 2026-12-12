import { describe, expect, it } from 'vitest';
import { decidePublicProxy } from './quewd-public-proxy';

describe('quewd public proxy', () => {
  it('passes every request outside its prefix to the app', () => {
    expect(decidePublicProxy('/app/explore', 'GET')).toEqual({ kind: 'pass' });
    expect(decidePublicProxy(undefined, 'GET')).toEqual({ kind: 'pass' });
  });

  it('forwards only the two exact allow-listed reads to legacy.quewd.com', () => {
    expect(
      decidePublicProxy('/__quewd_public/api/commerce/portfolio?scope=all', 'GET')
    ).toEqual({
      kind: 'forward',
      upstream: 'https://legacy.quewd.com/api/commerce/portfolio?scope=all',
    });
    expect(
      decidePublicProxy('/__quewd_public/api/commerce/catalog', 'GET')
    ).toEqual({
      kind: 'forward',
      upstream: 'https://legacy.quewd.com/api/commerce/catalog',
    });
  });

  it('refuses any other query, so callers cannot vary the upstream request', () => {
    for (const url of [
      '/__quewd_public/api/commerce/portfolio?x=1',
      '/__quewd_public/api/commerce/portfolio',
      '/__quewd_public/api/commerce/portfolio?scope=all&x=1',
      '/__quewd_public/api/commerce/catalog?scope=all',
    ])
      expect(decidePublicProxy(url, 'GET'), url).toEqual({
        kind: 'refuse',
        status: 404,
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
