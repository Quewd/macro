/**
 * parse(text): turns a typed prompt into a sheet (COMPILE-RULES section 9). Phase 1 ships the typed
 * stub only: it returns an empty sheet and the whole text as unmatched, so nothing the user wrote is
 * lost. Phase 4 fills in the lexicon match, the numbers and the gap analysis.
 */
import type { FieldId, PromptSheet, SheetIntent } from './types';

export interface ParseDetection {
  fieldId: FieldId;
  value: string | number | boolean | string[];
  /** 0.9 exact phrase, 0.7 synonym, 0.5 fuzzy (section 9, step 2). */
  confidence: number;
  /** The text span the value came from. */
  source: string;
}

export interface ParseResult {
  sheet: PromptSheet;
  /** Detected fields above 0.6 confidence (empty in the stub). */
  detected: ParseDetection[];
  /** Detected fields below 0.6, shown as suggestions (empty in the stub). */
  suggestions: ParseDetection[];
  /** Text no rule matched; goes to `notes` verbatim. */
  unmatched: string;
}

export function parse(
  text: string,
  intent: SheetIntent = 'create'
): ParseResult {
  return {
    sheet: { sheetVersion: '1.0.0', intent },
    detected: [],
    suggestions: [],
    unmatched: text,
  };
}
