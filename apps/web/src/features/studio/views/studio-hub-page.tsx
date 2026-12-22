import { t } from '@app/lib/i18n';
import { MobileHeader } from '@components/app/mobile-header/mobile-header';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { SplitPanel } from '@components/app/split-panel';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { For, Show } from 'solid-js';
import { ToolCard } from '../components/tool-card';
import { STUDIO_GROUPS, type StudioGroup, toolsInGroup } from '../core/tools';
import { studioToolContent } from '../studio-navigation';

const groupTitle = (group: StudioGroup) => t(`studio.group_${group}`);

/** /app/studio with two or more working tools: each, grouped, opening its composer. */
export function StudioHubPage() {
  useSplitDisplayName(() => t('studio.title'));
  const layout = useSplitLayout();
  return (
    <SplitPanel.Root>
      <Show when={isTouchDevice()}>
        <MobileHeader>
          <MobileHeader.Title label={t('studio.title')} />
        </MobileHeader>
      </Show>
      <SplitPanel.Body>
        <div
          class="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-6 touch:pt-(--mobile-content-inset-top)"
          data-testid="studio-hub"
        >
          <header class="flex flex-col gap-1">
            {/* On a phone the shared header names the page. */}
            <h1 class="font-semibold text-2xl text-ink touch:sr-only">
              {t('studio.title')}
            </h1>
            <p class="text-ink-muted text-sm">{t('studio.subtitle')}</p>
          </header>
          <For
            each={STUDIO_GROUPS.filter(
              (group) => toolsInGroup(group).length > 0
            )}
          >
            {(group) => (
              <section class="flex flex-col gap-3">
                <h2 class="px-1 font-semibold text-ink-muted text-xs uppercase tracking-wide">
                  {groupTitle(group)}
                </h2>
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <For each={toolsInGroup(group)}>
                    {(tool) => (
                      <ToolCard
                        tool={tool}
                        onOpen={() =>
                          layout.openWithSplit(studioToolContent(tool.id))
                        }
                      />
                    )}
                  </For>
                </div>
              </section>
            )}
          </For>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
