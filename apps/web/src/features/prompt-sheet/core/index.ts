/**
 * Prompt sheet library: one standard sheet (the shot, the virtual rig, virtual post), a
 * deterministic compiler per model family, a linter and a differ. Pure TypeScript, no
 * dependencies, client-safe. Import from "@repo/utils/lib/prompt-sheet".
 */
export * from './catalog';
export {
  COMPILER_VERSION,
  type CompileResult,
  compile,
  type FamilyLimits,
  limitsFor,
  spellForSpeech,
} from './compile';
export {
  changesOnly,
  diff,
  type FieldChange,
  type ReferenceChange,
  type SheetDiff,
} from './diff';
export {
  FIELD_DEFS,
  type FieldDef,
  type Honoured,
  type ToolKey,
  type ToolSupport,
} from './field-defs';
export {
  CORE_LINT_RULES,
  hasLintErrors,
  LINT_RULES,
  type LintContext,
  type LintHit,
  type LintRule,
  lint,
} from './lint';
export { MERGED_LINT_RULES } from './lint-merged';
export { type ParseDetection, type ParseResult, parse } from './parse';
export {
  CAMERA_PRESETS,
  CONFLICT_RULES,
  type ConflictRule,
  type FieldMap,
  familyOf,
  flattenSheet,
  isEditRecipe,
  type ResolvedParams,
  type ResolvedReference,
  type ResolvedSheet,
  type ResolveNote,
  resolve,
} from './resolve';
export {
  type MoveDelivery,
  moveDelivery,
  ROUTES,
  type RouteCapabilities,
  routeFor,
} from './routes';
export {
  type CompiledSection,
  type DroppedEntry,
  type RoleSentenceInput,
  referenceRoleSentence,
  type SectionId,
} from './sections';
export * from './types';
