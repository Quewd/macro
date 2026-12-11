import { afterEach, describe, expect, it } from 'vitest';
import {
  appendMetaClickIds,
  metaClickHeaders,
  metaClickIds,
  rememberMetaClick,
} from './metaClickIds';
import { isProductionMetaHost } from './metaHost';

afterEach(() => {
  document.cookie = '_fbp=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  document.cookie = '_fbc=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
});

describe('meta click ids', () => {
  it('reads production pixel cookies and ignores other hosts', () => {
    document.cookie = '_fbp=fb.1.2.3';
    document.cookie = '_fbc=fb.1.4.Ab';
    expect(metaClickIds('dev.quewd.com')).toEqual({});

    expect(metaClickIds('quewd.com')).toEqual({
      fbp: 'fb.1.2.3',
      fbc: 'fb.1.4.Ab',
    });

    const url = new URL('https://v2-api.quewd.com/auth/login/sso');
    appendMetaClickIds(url, 'quewd.com');
    expect(url.searchParams.get('fbp')).toBe('fb.1.2.3');
    expect(url.searchParams.get('fbc')).toBe('fb.1.4.Ab');
    expect(metaClickHeaders('quewd.com')).toEqual({
      'X-Quewd-Fbp': 'fb.1.2.3',
      'X-Quewd-Fbc': 'fb.1.4.Ab',
    });
  });

  it('drops click ids that are not safe to forward', () => {
    document.cookie = '_fbp=fb.1.2.3%3Cscript%3E';
    expect(metaClickIds('www.quewd.com').fbp).toBeUndefined();
  });

  it('keeps the ad click from a landing url the pixel never saw', () => {
    rememberMetaClick('?fbclid=IwAR0abc_-1', 'dev.quewd.com');
    expect(metaClickIds('quewd.com').fbc).toBeUndefined();

    rememberMetaClick('?fbclid=%3Cscript%3E', 'quewd.com');
    expect(metaClickIds('quewd.com').fbc).toBeUndefined();

    rememberMetaClick('?utm_source=meta&fbclid=IwAR0abc_-1', 'quewd.com');
    const stored = metaClickIds('quewd.com').fbc;
    expect(stored).toMatch(/^fb\.1\.\d+\.IwAR0abc_-1$/);

    document.cookie = '_fbc=fb.1.111.IwAR0abc_-1';
    rememberMetaClick('?fbclid=IwAR0abc_-1', 'quewd.com');
    expect(metaClickIds('quewd.com').fbc).toBe('fb.1.111.IwAR0abc_-1');

    rememberMetaClick('?fbclid=IwAR9new', 'quewd.com');
    expect(metaClickIds('quewd.com').fbc).toMatch(/^fb\.1\.\d+\.IwAR9new$/);
  });
});

describe('production Meta pixel host', () => {
  it('allows only the production site', () => {
    expect(isProductionMetaHost('quewd.com')).toBe(true);
    expect(isProductionMetaHost('www.quewd.com')).toBe(true);
    for (const host of [
      'dev.quewd.com',
      'staging.quewd.com',
      'app.quewd.com',
      'macro.com',
      'localhost',
    ]) {
      expect(isProductionMetaHost(host)).toBe(false);
    }
  });
});
