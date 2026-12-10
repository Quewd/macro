import { initSync } from '@ironcalc/wasm';
import wasmModule from '@ironcalc/wasm/wasm_bg.wasm';
import { createInitializedSpreadsheetCalculator } from '@quewd/spreadsheet/calculation';

/** Cloudflare supplies a precompiled module; no runtime WASM compilation/fetch. */
export function createWorkerSpreadsheetCalculator() {
  initSync({ module: wasmModule });
  return createInitializedSpreadsheetCalculator();
}
