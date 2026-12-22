import { PaywallMessages } from '@core/constant/PaywallState';
import { describe, expect, it } from 'vitest';
import * as docsLinks from './docs-links';

/** Every string reachable from a value, so nested records are checked too. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value && typeof value === 'object') {
    return Object.values(value).flatMap(strings);
  }
  return [];
}

// The raw source of every file under src/lib/constants, tests excluded, so a
// link hidden in a comment or an unexported constant is caught as well.
const constantSources = import.meta.glob<string>(['./*.ts', '!./*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('docs links', () => {
  it('give no address while the docs site is not up, so no Documentation button shows', () => {
    expect(docsLinks.DOCS_PUBLISHED).toBe(false);
    expect(
      docsLinks.docsLink(docsLinks.LIST_VIEW_DOCS_URL.mail)
    ).toBeUndefined();
    expect(docsLinks.docsLink(undefined)).toBeUndefined();
  });

  it('point at Quewd docs', () => {
    expect(docsLinks.DOCS_BASE).toBe('https://quewd.com/docs');
    for (const url of strings(docsLinks)) {
      expect(url.startsWith(docsLinks.DOCS_BASE)).toBe(true);
    }
  });

  it('never name quewd.com in an exported constant', () => {
    const offenders = strings(docsLinks).filter((url) =>
      url.includes('quewd.com')
    );
    expect(offenders).toEqual([]);
  });

  it('never name quewd.com anywhere under src/lib/constants', () => {
    expect(Object.keys(constantSources).length).toBeGreaterThan(0);
    const offenders = Object.entries(constantSources)
      .filter(([, source]) => source.includes('quewd.com'))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it('build every paywall Learn more link from DOCS_BASE', () => {
    const urls = Object.values(PaywallMessages).flatMap(({ learnMoreUrl }) =>
      learnMoreUrl ? [learnMoreUrl] : []
    );
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url.startsWith(`${docsLinks.DOCS_BASE}/`)).toBe(true);
    }
  });
});
