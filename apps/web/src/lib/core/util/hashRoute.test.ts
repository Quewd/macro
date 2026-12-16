import { describe, expect, it } from 'vitest';
import { hashRoute, webPagePath } from './hashRoute';

const at = (url: string) => new URL(url);

describe('hashRoute', () => {
  it('is the route a native app keeps in the hash', () => {
    expect(hashRoute(at('https://quewd.com/app/#/tasks?view=1'))).toBe(
      '/tasks?view=1'
    );
    expect(hashRoute(at('http://tauri.localhost/#/home'))).toBe('/home');
  });

  it('is nothing on the website, whose hash is not a route', () => {
    expect(hashRoute(at('https://quewd.com/app/tasks'))).toBeUndefined();
    expect(hashRoute(at('https://quewd.com/app/tasks#note'))).toBeUndefined();
  });
});

describe('webPagePath', () => {
  it('is the website path of the page, in the app and on the website', () => {
    expect(webPagePath(at('https://quewd.com/app/#/channels/c1?m=2'))).toBe(
      '/app/channels/c1?m=2'
    );
    expect(webPagePath(at('https://quewd.com/app/channels/c1?m=2#x'))).toBe(
      '/app/channels/c1?m=2'
    );
  });
});
