import { describe, expect, it } from 'vitest';
import { showsDeveloperTools } from './developer-tools';

const page = { dev: true, desktopApp: false, hostname: 'localhost' };

describe('showsDeveloperTools', () => {
  it('shows them in a development build opened on this computer', () => {
    expect(showsDeveloperTools(page)).toBe(true);
  });

  it.each(['quewd.com', 'www.quewd.com', 'app.quewd.com', 'v2.quewd.com'])(
    'hides them on %s, which serves a development build',
    (hostname) => {
      expect(showsDeveloperTools({ ...page, hostname })).toBe(false);
    }
  );

  it('hides them in the desktop app and in a production build', () => {
    expect(showsDeveloperTools({ ...page, desktopApp: true })).toBe(false);
    expect(showsDeveloperTools({ ...page, dev: false })).toBe(false);
  });
});
