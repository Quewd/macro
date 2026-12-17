import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { paneGoBack } from '@components/app/split-layout/pane-back';
import { SplitPanel } from '@components/app/split-panel';
import ArrowLeftIcon from '@icon/system/regular/arrow-left.svg';
import { Button } from '@ui/components/Button';
import { type JSX, type ParentProps, Show } from 'solid-js';

/** The one column every Quips page sits in, with its title row. */
export function QuipsPage(
  props: ParentProps<{ title: string; back?: boolean; action?: JSX.Element }>
) {
  const panel = useSplitPanelOrThrow();
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <div class="size-full overflow-y-auto">
          <div class="mx-auto flex min-h-full w-full max-w-[600px] flex-col border-edge pb-24 sm:border-x">
            {/* A phone floats the app's own menu and back buttons over the top. */}
            <header class="flex min-h-13 items-center gap-2 px-4 py-2 touch:max-sm:pt-[calc(var(--safe-top,0px)+var(--mobile-chrome-button-size)+var(--mobile-chrome-gap))]">
              <Show when={props.back}>
                <Button
                  variant="ghost"
                  size="sm"
                  class="touch:max-sm:hidden"
                  aria-label={t('quips.back')}
                  onClick={() => paneGoBack(panel.handle)}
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
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
