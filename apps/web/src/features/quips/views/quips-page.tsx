import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { paneGoBack } from '@components/app/split-layout/pane-back';
import { SplitPanel } from '@components/app/split-panel';
import ArrowLeftIcon from '@icon/system/regular/arrow-left.svg';
import { Button } from '@ui/components/Button';
import { type JSX, type ParentProps, Show } from 'solid-js';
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
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <div class="@container size-full overflow-y-auto">
          <div class="mx-auto flex min-h-full w-full max-w-[940px] items-start justify-center gap-6 px-0 @[860px]:px-4">
            <div
              data-testid="quips-column"
              class="flex min-h-full w-full max-w-[600px] min-w-0 flex-1 flex-col border-edge-muted pb-24 sm:border-x"
            >
              {/* A phone floats the app's own menu and back buttons over the top. */}
              <header class="flex min-h-13 items-center gap-2 border-edge-muted border-b px-4 py-2 touch:max-sm:pt-[calc(var(--safe-top,0px)+var(--mobile-chrome-button-size)+var(--mobile-chrome-gap))]">
                <Show when={props.back}>
                  <Button
                    variant="ghost"
                    size="sm"
                    class={props.onBack ? undefined : 'touch:max-sm:hidden'}
                    aria-label={t('quips.back')}
                    data-testid="quips-back"
                    onClick={() =>
                      props.onBack ? props.onBack() : paneGoBack(panel.handle)
                    }
                  >
                    <ArrowLeftIcon class="size-4" />
                  </Button>
                </Show>
                <h1 class="min-w-0 flex-1 truncate font-bold text-ink text-xl">
                  {props.title}
                </h1>
                {props.action}
              </header>
              {props.children}
            </div>
            <aside
              data-testid="quips-side"
              class="sticky top-4 mt-4 hidden w-72 shrink-0 @[860px]:block"
            >
              <QuipsSideColumn />
            </aside>
          </div>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
