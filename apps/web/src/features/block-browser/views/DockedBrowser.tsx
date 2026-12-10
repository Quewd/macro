import {
  RightPanel,
  RightPanelToggle,
  rightPanel,
} from '@components/app/right-panel';
import { BrowserView } from './BrowserView';

/**
 * The window's docked right panel, as the app shell mounts it: the browser
 * fills it, its tab row is the panel's top row and ends with the panel's
 * toggle. Opened empty, it shows the launcher, so it is never blank.
 */
export function DockedBrowser() {
  return (
    <RightPanel bare>
      <BrowserView
        docked={{ onClose: rightPanel.close, end: <RightPanelToggle /> }}
      />
    </RightPanel>
  );
}
