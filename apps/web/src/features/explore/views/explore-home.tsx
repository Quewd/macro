import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { openExternalUrl } from '@core/util/url';
import CompassIcon from '@phosphor/compass.svg';
import { useQuery } from '@tanstack/solid-query';
import { EmptyStatePanel } from '@ui';
import { Button } from '@ui/components/Button';
import { For, Match, Switch } from 'solid-js';
import {
  ExploreAskBand,
  ExploreBand,
  ExploreLiveAction,
  ExploreOffers,
  ExplorePortfolio,
  ExploreServices,
  ExploreTopRow,
  ReviewStars,
} from '../components/explore-sections';
import {
  type AskKey,
  type ExploreContent,
  groupViewAllHref,
  liveHref,
} from '../core/explore-model';
import { exploreQueryOptions } from '../queries/explore-query';

/**
 * Explore's page: quewd.com's Explore home, video-first, from the live public
 * catalog and portfolio. `onAsk` receives the words to send to Q; everything
 * V2 has no page for opens on quewd.com. Cached content stays on screen
 * through a failed refetch (FE-48).
 */
export function ExploreView(props: { onAsk: (input: string) => void }) {
  const query = useQuery(() => exploreQueryOptions());
  return (
    <div class="@container h-full min-h-0 overflow-y-auto bg-panel">
      <Switch>
        <Match when={query.data}>
          {(content) => (
            <ExploreHome
              content={content()}
              onAsk={(key) => props.onAsk(t(`explore.ask_${key}Prompt`))}
              onCustom={() => props.onAsk(t('explore.custom_prompt'))}
            />
          )}
        </Match>
        <Match when={query.isPending}>
          <ExploreSkeleton />
        </Match>
        <Match when={query.isError}>
          <EmptyStatePanel
            centered
            graphic={CompassIcon}
            graphicClass="size-14 text-ink-muted"
            title={t('explore.errorTitle')}
            description={t('explore.errorBody')}
            descriptionClass="mt-1 text-balance"
            actionsClass="mt-5 flex-row @max-sm:flex-row"
            primaryAction={{
              label: t('explore.retry'),
              onClick: () => fireAndForget(query.refetch(), 'explore-retry'),
            }}
            secondaryAction={{
              label: t('explore.openOnQuewd'),
              onClick: () => openExternalUrl(liveHref('/explore')),
            }}
            class="px-4 touch:px-(--mobile-chrome-gutter) @4xl:px-4"
          />
        </Match>
      </Switch>
    </div>
  );
}

function ExploreHome(props: {
  content: ExploreContent;
  onAsk: (key: AskKey) => void;
  onCustom: () => void;
}) {
  return (
    <main
      class="mx-auto flex w-full max-w-[1600px] flex-col gap-12 px-4 py-5 touch:px-(--mobile-chrome-gutter) @3xl:px-6 @3xl:py-6"
      data-testid="explore-home"
    >
      <h1 class="sr-only">{t('nav.explore')}</h1>
      <ExploreTopRow tiles={props.content.top} />
      <ExploreServices
        tiles={props.content.services}
        studioHref={liveHref('/studio')}
      />
      <ExploreAskBand onAsk={props.onAsk} />
      <ExplorePortfolio
        group="shorts"
        title={t('explore.shorts_title')}
        body={t('explore.shorts_body')}
        viewAllHref={groupViewAllHref('shorts')}
        tiles={props.content.shorts}
      />
      <ExploreBand
        testId="explore-talent-band"
        eyebrow={t('explore.talent_eyebrow')}
        body={t('explore.talent_body')}
        action={
          <ExploreLiveAction
            href={liveHref('/talent/apply')}
            label={t('explore.talent_action')}
          />
        }
      />
      <ExploreBand
        testId="explore-reviews"
        icon={<ReviewStars />}
        eyebrow={t('explore.reviews_title')}
        body={t('explore.reviews_rating')}
        action={
          <ExploreLiveAction
            href={liveHref('/explore')}
            label={t('explore.reviews_action')}
          />
        }
      />
      <ExploreOffers
        posters={props.content.offers}
        viewAllHref={liveHref('/explore/everything')}
      />
      <ExplorePortfolio
        group="content"
        title={t('explore.content_title')}
        body={t('explore.content_body')}
        viewAllHref={groupViewAllHref('content')}
        tiles={props.content.content}
      />
      <ExploreBand
        testId="explore-custom"
        eyebrow={t('explore.custom_eyebrow')}
        title={t('explore.custom_title')}
        body={t('explore.custom_body')}
        action={
          <Button
            variant="primary"
            size="md"
            class="shrink-0"
            data-testid="explore-custom-action"
            onClick={() => props.onCustom()}
          >
            {t('explore.custom_action')}
          </Button>
        }
      />
    </main>
  );
}

/** The loaded page's first screen, in place, while the catalog loads. */
function ExploreSkeleton() {
  return (
    <div
      class="mx-auto flex w-full max-w-[1600px] flex-col gap-12 px-4 py-5 @3xl:px-6 @3xl:py-6"
      aria-busy="true"
    >
      <div class="flex gap-4 overflow-hidden">
        <For each={[0, 1, 2]}>
          {() => (
            <div class="flex w-[min(512px,82%)] shrink-0 flex-col gap-2">
              <div class="skeleton-shimmer aspect-video rounded-lg bg-skeleton" />
              <div class="skeleton-shimmer h-4 w-24 rounded-sm bg-skeleton" />
            </div>
          )}
        </For>
      </div>
      <div class="grid grid-cols-2 gap-3 @3xl:grid-cols-3">
        <For each={[0, 1, 2, 3, 4, 5]}>
          {() => (
            <div class="skeleton-shimmer aspect-[16/10] rounded-xl bg-skeleton" />
          )}
        </For>
      </div>
    </div>
  );
}
