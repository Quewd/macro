import { describe, expect, it } from 'vitest';
import { envTitlePrefix } from './tabTitle';

describe('envTitlePrefix', () => {
  it('marks a development build on a dev machine', () => {
    expect(
      envTitlePrefix({
        local: false,
        dev: true,
        hostname: 'localhost',
        port: '3009',
      })
    ).toBe('[D] ');
  });

  it.each(['v2.quewd.com', 'quewd.com', 'app.quewd.com'])(
    'shows plain Quewd on the public site %s',
    (hostname) => {
      expect(
        envTitlePrefix({ local: false, dev: true, hostname, port: '' })
      ).toBe('');
    }
  );

  it('keeps the local stack marker with its port', () => {
    expect(
      envTitlePrefix({
        local: true,
        dev: true,
        hostname: 'localhost',
        port: '3041',
      })
    ).toBe('[L:1] ');
  });

  it('has no marker in production', () => {
    expect(
      envTitlePrefix({
        local: false,
        dev: false,
        hostname: 'localhost',
        port: '',
      })
    ).toBe('');
  });
});
