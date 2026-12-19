import { createSignal } from 'solid-js';
import { runYapToEnd, type YapResult } from '../core/engine';

export type YapPanelState =
  | { phase: 'closed' }
  | { phase: 'loading'; source: string; rows: number }
  | {
      phase: 'done';
      source: string;
      rows: number;
      result: YapResult;
      before: number;
      after: number;
    }
  | { phase: 'error'; source: string; rows: number };

const [state, setState] = createSignal<YapPanelState>({ phase: 'closed' });
export const yapPanel = state;

let current: AbortController | undefined;
const words = (text: string) => text.split(/\s+/u).filter(Boolean).length;

export function closeYap() {
  current?.abort();
  current = undefined;
  setState({ phase: 'closed' });
}

/** Yap a conversation excerpt: the shortest version that loses no context. */
export async function openYap(source: string, rows = 1) {
  current?.abort();
  const controller = new AbortController();
  current = controller;
  setState({ phase: 'loading', source, rows });
  try {
    const { yapModelCalls } = await import('../core/models');
    const result = await runYapToEnd(
      { mode: 'condense', text: source },
      yapModelCalls,
      { signal: controller.signal }
    );
    if (controller.signal.aborted) return;
    setState({
      phase: 'done',
      source,
      rows,
      result,
      before: words(source),
      after: words(result.text),
    });
  } catch {
    if (!controller.signal.aborted) setState({ phase: 'error', source, rows });
  }
}
