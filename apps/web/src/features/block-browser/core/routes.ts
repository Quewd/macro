import type { SplitContent } from '@components/app/split-layout/layoutManager';

/** The split component that is a browser tab. */
export const BROWSER_COMPONENT_ID = 'browser';
/** The split component a new split or tab opens: the launcher. */
export const NEW_TAB_COMPONENT_ID = 'new-tab';

/** What a new split or desktop tab opens. */
export function newTabContent(): SplitContent {
  return { type: 'component', id: NEW_TAB_COMPONENT_ID };
}
