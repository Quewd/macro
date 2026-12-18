import { createSignal } from 'solid-js';

/** What the Quips home column shows besides the feed. */
export type QuipsHomeView =
  | { kind: 'feed' }
  | { kind: 'notifications' }
  | { kind: 'reports' }
  | { kind: 'search'; query: string }
  | { kind: 'tag'; tag: string };

const [view, setView] = createSignal<QuipsHomeView>({ kind: 'feed' });

export const quipsHomeView = view;
export const setQuipsHomeView = setView;
