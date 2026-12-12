import { SplitPanel } from '@components/app/split-panel';
import { ExploreView } from './explore-home';

/**
 * Explore inside a split. The panel has no colour of its own, so the split's
 * cell field shows behind the whole page, as in Eric's design.
 */
export function ExplorePanel() {
  return (
    <SplitPanel.Root class="bg-transparent">
      <SplitPanel.Body>
        <ExploreView />
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
