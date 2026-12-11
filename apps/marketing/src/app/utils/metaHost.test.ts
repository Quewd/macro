import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isProductionMetaHost } from './metaHost';

const siteRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('production Meta pixel host', () => {
  it('allows only the production site', () => {
    expect(isProductionMetaHost('quewd.com')).toBe(true);
    expect(isProductionMetaHost('www.quewd.com')).toBe(true);
    for (const host of [
      'dev.quewd.com',
      'staging.quewd.com',
      'app.quewd.com',
      'macro.com',
      'www.macro.com',
      'localhost',
      '127.0.0.1',
    ]) {
      expect(isProductionMetaHost(host)).toBe(false);
    }
  });

  it('uses the same allowlist in the pages that load the pixel before the bundle', () => {
    const allowlist =
      "location.hostname === 'quewd.com' || location.hostname === 'www.quewd.com'";
    for (const file of ['index.html', 'start.html']) {
      const html = readFileSync(resolve(siteRoot, file), 'utf8');
      expect(html).toContain(allowlist);
      expect(html).not.toContain('639142540393286');
      expect(html).toContain("fbq('init', '%VITE_META_PIXEL_ID%')");
    }
  });
});
