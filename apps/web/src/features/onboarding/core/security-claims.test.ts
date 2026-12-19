/** @vitest-environment node */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * Promises about security that nobody has shown to be true of Quewd's servers
 * and staff. Add one to a screen only with proof, and take it off this list.
 */
const UNPROVEN = [
  /\bencrypted\b[^.]{0,60}\bat rest\b/i,
  /\bseparate environment\b/i,
  /\bconfidentiality obligations\b/i,
  /\bauthorized engineering staff\b/i,
  /\b(SOC ?2|ISO ?27001|CASA Tier|HIPAA)\b/,
  // This address shows the home page, so it is no evidence of anything.
  /quewd\.com\/dpa\b/,
];

/** Where the app tells people about their data. */
const PLACES = [
  'features/auth',
  'features/connector-import',
  'features/explore',
  'features/onboarding',
  'features/public-site',
  'features/settings',
  'lib/core/email-link',
  'lib/i18n/locales/en',
];

function screens(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === 'generated' ? [] : screens(path);
    return /\.(tsx?|json)$/.test(entry.name) && !/\.test\./.test(entry.name)
      ? [path]
      : [];
  });
}

// Markup and line breaks split a sentence in the source, not on the screen.
const asRead = (source: string) =>
  source.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ');

it('claims no security measure that is not proven', () => {
  const claims = PLACES.flatMap((place) => screens(join(SRC, place))).flatMap(
    (path) => {
      const source = readFileSync(path, 'utf8');
      return UNPROVEN.filter(
        (claim) => claim.test(source) || claim.test(asRead(source))
      ).map((claim) => `${path.slice(SRC.length)}: ${claim}`);
    }
  );
  expect(claims).toEqual([]);
});
