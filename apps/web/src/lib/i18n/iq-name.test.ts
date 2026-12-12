import {
  MACRO_AGENT_NAME,
  MACRO_HARNESS_NAME,
} from '@core/constant/quewdAgent';
import { describe, expect, it } from 'vitest';

const locales = import.meta.glob<{ default: Record<string, unknown> }>(
  './locales/en/*.ts',
  { eager: true }
);

function strings(value: unknown, path: string, out: [string, string][]) {
  if (typeof value === 'string') out.push([path, value]);
  else if (value && typeof value === 'object')
    for (const [key, inner] of Object.entries(value))
      strings(inner, `${path}.${key}`, out);
  return out;
}

// Eric 12-11: the assistant is "iQ" now, not "Q.".
describe('the assistant is called iQ', () => {
  it('in every English string', () => {
    const all: [string, string][] = [];
    for (const [file, module] of Object.entries(locales))
      strings(module.default, file, all);
    const left = all.filter(([, text]) => /(^|[^\w.])Q\.(?!\w)/.test(text));
    expect(left).toEqual([]);
    expect(all.some(([, text]) => text.includes('Ask iQ'))).toBe(true);
    expect(all.some(([, text]) => text === 'Message iQ')).toBe(true);
  });

  it('as its display name', () => {
    expect(MACRO_AGENT_NAME).toBe('iQ');
    expect(MACRO_HARNESS_NAME).toBe('iQ');
  });
});
