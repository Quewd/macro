import { describe, expect, it } from 'vitest';
import { apiShape, browserLabel, screenName } from './speed-beacon';

const HANDLE = ['jane.doe', 'example.test'].join('@');

describe('speed beacon privacy', () => {
  it('names a screen by its first plain path word only', () => {
    expect(screenName('/app')).toBe('home');
    expect(screenName('/app/explore')).toBe('explore');
    expect(screenName('/app/assets/folder/1234')).toBe('assets');
    expect(screenName('/app/p/someone')).toBe('other');
    expect(screenName('/app/some-person-slug')).toBe('other');
  });

  it('never lets an id or odd segment through as a screen name', () => {
    expect(screenName('/app/0198f3a2-aaaa')).toBe('other');
    expect(screenName(`/app/${HANDLE}`)).toBe('other');
    expect(screenName('/app/Some Project')).toBe('other');
  });

  it('strips ids and query strings from API shapes', () => {
    expect(apiShape('https://quewd.com/dss/items/soup/graphql?x=secret')).toBe(
      'dss/items'
    );
    expect(apiShape('https://quewd.com/dss/0198f3a2/comments')).toBe('dss');
    expect(apiShape(`https://quewd.com/auth/${HANDLE}`)).toBe('auth');
    expect(apiShape('https://quewd.com/some-handle/profile')).toBe('x');
  });

  it('keeps only browser family, major version and OS', () => {
    const ua =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
    expect(browserLabel(ua)).toBe('safari17-mac');
    expect(
      browserLabel('Mozilla/5.0 (Linux; Android 14) Chrome/124.0.0.0 Mobile')
    ).toBe('chrome124-android');
  });
});
