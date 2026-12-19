/** @vitest-environment node */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const SRC = `${dirname(fileURLToPath(import.meta.url))}/`;
// The documentation site beside this one.
const DOCS = `${resolve(SRC, '..', '..', 'docs')}/`;

/**
 * Certifications and audits Quewd does not have. Mock product screens may
 * show other companies asking for them; those are listed below by path.
 */
const UNPROVEN = [
  /\b(SOC ?2|ISO ?27001|CASA Tier|HIPAA[- ]compliant)\b/,
  /\bencrypted\b[^.]{0,60}\bat rest\b/i,
  /\bTrust Center\b/,
  /security\.(quewd|macro)\.com/,
];

/** Made-up customers in product mockups, not claims about Quewd. */
const MOCKUPS = [
  'app/components/featureGraphics/CrmGraphics.tsx',
  'app/components/sections/TasksTeamBoards.tsx',
];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return entry.name === 'node_modules' ? [] : files(path);
    return /\.(tsx?|mdx?|json)$/.test(entry.name) && !/\.test\./.test(entry.name)
      ? [path]
      : [];
  });
}

it('claims no certification or audit Quewd does not have', () => {
  const claims = [...files(SRC), ...files(DOCS)]
    .filter((path) => !MOCKUPS.some((mockup) => path.endsWith(mockup)))
    .flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      return UNPROVEN.filter((claim) => claim.test(source)).map(
        (claim) => `${path}: ${claim}`
      );
    });
  expect(claims).toEqual([]);
});

/**
 * Macro's funding, user counts, GitHub stars, customer quotes and its
 * model-provider agreements describe Macro, not Quewd.
 */
const MACRO_FIGURES = [
  /\ba16z\b|Andreessen Horowitz/,
  /\$30M/,
  /\b170k\b/i,
  /zero data retention|\bZDR\b/i,
  /agreements with\s+OpenAI/i,
  /attributed customer quotes/,
  /#1 trending/,
  /api\.github\.com\/repos\/macro-inc/,
  /customer-love/,
];

it('repeats none of Macro’s figures or customer quotes', () => {
  const figures = [...files(SRC), ...files(DOCS)]
    .filter((path) => !/\/routes\/posts\//.test(path))
    .flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      return MACRO_FIGURES.filter((figure) => figure.test(source)).map(
        (figure) => `${path.replace(SRC, 'src/')}: ${figure}`
      );
    });
  expect(figures).toEqual([]);
});
