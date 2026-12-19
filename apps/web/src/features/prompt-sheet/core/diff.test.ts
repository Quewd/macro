import { describe, expect, it } from 'vitest';

import { changesOnly, diff } from './diff';
import { example1Sheet, patchSheet } from './fixtures';
import { parse } from './parse';

describe('diff', () => {
  it('is empty for equal sheets, whatever the key order', () => {
    const a = example1Sheet();
    const reversed = JSON.parse(JSON.stringify(a), (_key, value: unknown) =>
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value as Record<string, unknown>).reverse()
          )
        : value
    );
    expect(diff(a, reversed).isEmpty).toBe(true);
  });

  it('lists only the changed fields, with before and after', () => {
    const a = example1Sheet();
    const b = patchSheet(a, {
      rig: { light: { lt_time: 'Golden hour', lt_ratio: undefined } },
    });
    const d = diff(a, b);
    expect(d.changedIds).toEqual(['lt_time', 'lt_ratio']);
    expect(d.changed[0]).toEqual({
      id: 'lt_time',
      stage: 'rig',
      group: 'light',
      before: 'Morning',
      after: 'Golden hour',
    });
    expect(d.changed[1]?.after).toBeUndefined();
    expect(changesOnly(d, ['lt_time', 'lt_ratio'])).toBe(true);
    expect(changesOnly(d, ['lt_time'])).toBe(false);
  });

  it('reports reference and top-level changes', () => {
    const a = example1Sheet();
    const b = patchSheet(a, { family: 'kling', references: [] });
    const d = diff(a, b);
    expect(d.top).toEqual(['family']);
    expect(d.references).toHaveLength(1);
    expect(changesOnly(d, [])).toBe(false);
  });

  it('compares list fields by value', () => {
    const a = example1Sheet();
    const b = patchSheet(a, {
      shot: { action: { act_gestures: ['Open palms', 'Shrug'] } },
    });
    expect(diff(a, b).changedIds).toEqual(['act_gestures']);
  });
});

describe('parse (phase 1 stub)', () => {
  it('returns an empty sheet and the whole text as unmatched', () => {
    const result = parse('me sitting in my office talking to camera');
    expect(result.sheet).toEqual({ sheetVersion: '1.0.0', intent: 'create' });
    expect(result.unmatched).toBe('me sitting in my office talking to camera');
    expect(result.detected).toEqual([]);
    expect(result.suggestions).toEqual([]);
  });
});
