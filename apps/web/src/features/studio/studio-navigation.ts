import type { SplitLocation } from '@app/lib/split-router';
import { paneRoute } from '@app/routes/app-route';
import type { SplitContent } from '@components/app/split-layout/layoutManager';
import type { StudioToolId } from './core/tools';

/** Studio's hub in a pane (`/app/studio`). */
export function studioContent(): SplitContent {
  const location: SplitLocation = {
    route: paneRoute({ id: 'view-studio', params: {} }),
  };
  return { type: 'component', id: 'studio', entryMetadata: location };
}

/** One Studio tool in a pane (`/app/studio/:tool`). */
export function studioToolContent(tool: StudioToolId): SplitContent {
  const location: SplitLocation = {
    route: paneRoute({ id: 'view-studio-tool', params: { tool } }),
  };
  return {
    type: 'component',
    id: 'studio-tool',
    params: { tool },
    entryMetadata: location,
  };
}
