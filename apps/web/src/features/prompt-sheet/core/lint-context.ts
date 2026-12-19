/**
 * Shared types and small readers for the lint rules (lint.ts and lint-merged.ts).
 */
import type { CompileResult } from './compile';
import type { FieldMap, ResolvedSheet } from './resolve';
import type { RouteCapabilities } from './routes';
import type {
  Beat,
  FieldId,
  LintSeverity,
  ModelFamily,
  PromptSheet,
} from './types';

export interface LintContext {
  sheet: PromptSheet;
  r: ResolvedSheet;
  /** Every value the user set, untouched. */
  raw: FieldMap;
  route: RouteCapabilities;
  compiled: CompileResult;
  family: ModelFamily;
  isVideo: boolean;
  beats: Beat[];
  /** Every free-text value in the sheet, with the field it came from. */
  texts: Array<{ id: string; text: string }>;
}

export interface LintHit {
  message: string;
  fieldIds?: string[];
  fix?: string;
  /** Overrides the rule's severity for this hit. */
  severity?: LintSeverity;
}

export interface LintRule {
  id: string;
  severity: LintSeverity;
  description: string;
  check: (ctx: LintContext) => LintHit[];
}

export const VIDEO_FAMILIES: readonly ModelFamily[] = [
  'seedance',
  'kling',
  'dop',
  'generic-video',
];

export function rawStr(ctx: LintContext, id: FieldId): string | undefined {
  const v = ctx.raw[id];
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

export function rawList(ctx: LintContext, id: FieldId): string[] {
  const v = ctx.raw[id];
  return Array.isArray(v) ? (v as string[]) : [];
}

export function rawNum(ctx: LintContext, id: FieldId): number | undefined {
  const v = ctx.raw[id];
  return typeof v === 'number' ? v : undefined;
}

export function hasText(ctx: LintContext, ids: readonly FieldId[]): boolean {
  return ids.some((id) => ctx.raw[id] !== undefined && ctx.raw[id] !== '');
}

export function textOf(ctx: LintContext, ids: readonly string[]): string {
  return ctx.texts
    .filter((t) => ids.includes(t.id))
    .map((t) => t.text)
    .join(' \n ');
}

export function numbered(prefix: string, ids: readonly string[]): string[] {
  return ids.map((id) => `${prefix}${id}`);
}
