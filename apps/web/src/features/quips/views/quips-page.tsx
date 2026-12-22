import { t } from '@app/lib/i18n';
import { PullToRefresh } from '@components/app/mobile/PullToRefresh';
import { refetchQueries } from '@components/app/mobile/pull-refresh-start';
import { MobileHeader } from '@components/app/mobile-header/mobile-header';
import {
  SplitHeaderLeft,
  SplitHeaderRight,
} from '@components/app/split-layout/components/SplitHeader';
import { StaticSplitLabel } from '@components/app/split-layout/components/SplitLabel';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { paneGoBack } from '@components/app/split-layout/pane-back';
import { SplitPanel } from '@components/app/split-panel';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import ArrowLeftIcon from '@icon/system/regular/arrow-left.svg';
import QuotesIcon from '@icon/system/regular/quotes.svg';
import { quipsKeys } from '@queries/quips/keys';
import { useQueryClient } from '@tanstack/solid-query';
import { Button } from '@ui/components/Button';
import { createSignal, type JSX, type ParentProps, Show } from 'solid-js';
import { QuipsSideColumn } from '../components/quips-side-column';

/**
 * The page every Quips view sits in: a feed column, and on a wide pane a
 * right column with search, trending tags and people to follow.
 */
export function QuipsPage(
  props: ParentProps<{
    title: string;
    back?: boolean;
    onBack?: () => void;
    action?: JSX.Element;
  }>
) {
  const panel = useSplitPanelOrThrow();
  const queryClient = useQueryClient();
  const [scroller, setScroller] = createSignal<HTMLDivElement>();
  return (
    <SplitPanel.Root>
      {/* The page's own top bar, like Assets and Chat: its title on the left, its actions on the right. */}
      <Show
        when={!isTouchDevice()}
        fallback={
          <MobileHeader
            trailing={<MobileHeader.Island>{props.action}</MobileHeader.Island>}
          >
            <MobileHeader.Title label={props.title} />
          </MobileHeader>
        }
      >
        <SplitHeaderLeft>
          <div class="my-auto flex h-full min-w-0 items-center">
            <StaticSplitLabel
              label={props.title}
              icon={<QuotesIcon class="size-4 shrink-0 text-ink-muted" />}
            />
          </div>
        </SplitHeaderLeft>
        <SplitHeaderRight>{props.action}</SplitHeaderRight>
      </Show>
      <SplitPanel.Body>
        {/* Every quips list, the person and the thread read again. */}
        <PullToRefresh
          scrollContainer={scroller}
          onRefresh={() => refetchQueries(queryClient, [quipsKeys._def])}
        />
        <div ref={setScroller} class="@container size-full overflow-y-auto">
          {/* Stretched, so the feed's side borders run the full height (audit #36). */}
          <div class="mx-auto flex min-h-full w-full max-w-[940px] items-stretch justify-center gap-6 px-0 @[860px]:px-4">
            <div
              data-testid="quips-column"
              class="flex min-h-full w-full max-w-[600px] min-w-0 flex-1 flex-col border-edge-muted pb-24 sm:border-x touch:max-sm:pt-[calc(var(--safe-top,0px)+var(--mobile-chrome-button-size)+var(--mobile-chrome-gap))]"
            >
              {/* A phone's top bar already has Back (audit #37). */}
              <Show when={props.back && !isTouchDevice()}>
                <div class="border-edge-muted border-b px-4 py-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('quips.back')}
                    data-testid="quips-back"
                    onClick={() =>
                      props.onBack ? props.onBack() : paneGoBack(panel.handle)
                    }
                  >
                    <ArrowLeftIcon class="size-4" />
                  </Button>
                </div>
              </Show>
              {props.children}
            </div>
            <aside
              data-testid="quips-side"
              class="sticky top-4 mt-4 hidden w-72 shrink-0 self-start @[860px]:block"
            >
              <QuipsSideColumn />
            </aside>
          </div>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
