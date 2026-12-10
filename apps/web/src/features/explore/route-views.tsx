import { openChatWithInputReplacingSplit } from '@app/features/chat/ChatWithAgentButton';
import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { SplitPanel } from '@components/app/split-panel';
import { fireAndForget } from '@core/util/fireAndForget';
import SparkleIcon from '@icon/system/regular/sparkle.svg';
import CompassIcon from '@phosphor/compass.svg';
import { EmptyStatePanel } from '@ui';
import { onMount } from 'solid-js';

/**
 * Explore: a full-width destination with no content yet. Until it has some,
 * it shows a real empty state whose action opens a new Q chat in this split.
 */
export const ExploreRouteView = withAuth(() => {
  const panel = useSplitPanelOrThrow();
  onMount(() => panel.handle.setDisplayName(t('nav.explore')));
  const askQ = () =>
    fireAndForget(
      openChatWithInputReplacingSplit('', panel.handle),
      'explore-ask-q'
    );
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <div class="@container h-full min-h-0 bg-panel">
          <EmptyStatePanel
            centered
            graphic={CompassIcon}
            graphicClass="size-14 text-ink-muted"
            title={t('explore.emptyTitle')}
            description={t('explore.emptyBody')}
            descriptionClass="mt-1 text-balance"
            actionsClass="mt-5 flex-row @max-sm:flex-row"
            primaryAction={{
              label: t('entityActions.askMacro'),
              icon: SparkleIcon,
              onClick: askQ,
            }}
            class="px-4 touch:px-(--mobile-chrome-gutter) @4xl:px-4"
          />
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
});
