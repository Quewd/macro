import { createSignal } from 'solid-js';

/**
 * Whether iQ's thread is the page in front. iQ opens inside Home's split
 * (`/home/agent/<id>`), so the split's content is Home either way; this is
 * what tells the two nav rows apart on the desktop panel and the phone menu.
 */
const [iqOpen, setIqOpen] = createSignal(false);

export { iqOpen, setIqOpen };

/** The nav rows' lit state: Home and iQ are never lit together. */
export function litNavRow(state: {
  /** Home is the page in front. */
  homeShown: boolean;
  /** iQ's thread is open in it. */
  threadOpen: boolean;
}): 'home' | 'iq' | undefined {
  if (!state.homeShown) return undefined;
  return state.threadOpen ? 'iq' : 'home';
}

/**
 * Whether a split's content is iQ's own thread. iQ also opens as its own page
 * (`/agent/<id>`), where Home's view is not mounted to report it.
 */
export function isIqContent(
  content: { type: string; id?: string } | undefined,
  threadId: string | undefined
): boolean {
  return (
    content?.type === 'agent' &&
    threadId !== undefined &&
    content.id === threadId
  );
}
