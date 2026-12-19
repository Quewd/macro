/**
 * diff(a, b): the fields that changed between two sheets, for "change only X" edits and for
 * re-running a generation with one field changed. Pure; order is stable (catalogue order).
 */
import { CATALOG } from './catalog';
import { flattenSheet } from './resolve';
import type { FieldId, FieldValue, PromptSheet, Reference } from './types';

export interface FieldChange {
  id: FieldId;
  stage: string;
  group: string;
  before: FieldValue | undefined;
  after: FieldValue | undefined;
}

export interface ReferenceChange {
  id: string;
  before: Reference | undefined;
  after: Reference | undefined;
}

export interface SheetDiff {
  changed: FieldChange[];
  /** Same ids as `changed`, for quick checks. */
  changedIds: FieldId[];
  references: ReferenceChange[];
  /** Top-level keys (intent, tool, model, family, locks, variantId, brandKitId) that differ. */
  top: string[];
  isEmpty: boolean;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  )
    return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keysA = Object.keys(a as Record<string, unknown>).sort();
  const keysB = Object.keys(b as Record<string, unknown>).sort();
  if (keysA.length !== keysB.length) return false;
  return keysA.every(
    (key, i) =>
      key === keysB[i] &&
      same(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key]
      )
  );
}

const TOP_KEYS = [
  'intent',
  'tool',
  'model',
  'family',
  'locks',
  'variantId',
  'brandKitId',
  'rigPreset',
  'postLookPreset',
] as const;

export function diff(a: PromptSheet, b: PromptSheet): SheetDiff {
  const fa = flattenSheet(a);
  const fb = flattenSheet(b);
  const changed: FieldChange[] = [];
  for (const def of CATALOG) {
    const before = fa[def.id];
    const after = fb[def.id];
    if (!same(before, after))
      changed.push({
        id: def.id,
        stage: def.stage,
        group: def.group,
        before,
        after,
      });
  }
  const refsA = new Map(
    (a.references ?? []).map((ref): [string, Reference] => [ref.id, ref])
  );
  const refsB = new Map(
    (b.references ?? []).map((ref): [string, Reference] => [ref.id, ref])
  );
  const references: ReferenceChange[] = [];
  for (const id of [...new Set([...refsA.keys(), ...refsB.keys()])].sort()) {
    const before = refsA.get(id);
    const after = refsB.get(id);
    if (!same(before, after)) references.push({ id, before, after });
  }
  const top = TOP_KEYS.filter((key) => !same(a[key], b[key])) as string[];
  return {
    changed,
    changedIds: changed.map((change) => change.id),
    references,
    top,
    isEmpty:
      changed.length === 0 && references.length === 0 && top.length === 0,
  };
}

/** True when the diff touches only the given fields (the "change only X" check). */
export function changesOnly(
  d: SheetDiff,
  allowed: readonly FieldId[]
): boolean {
  return (
    d.references.length === 0 &&
    d.top.length === 0 &&
    d.changedIds.every((id) => allowed.includes(id))
  );
}
