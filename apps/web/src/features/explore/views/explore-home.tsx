import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { openExternalUrl } from '@core/util/url';
import PlanetIcon from '@phosphor/planet.svg';
import { useQuery } from '@tanstack/solid-query';
import { EmptyStatePanel } from '@ui';
import { For, Match, onMount, Suspense, Switch } from 'solid-js';
import { ExploreHero } from '../components/explore-hero';
import {
  ExploreAskBand,
  ExploreBand,
  ExploreLiveAction,
  ExploreOffers,
  ExplorePortfolio,
  ExploreServices,
  ExploreTopRow,
} from '../components/explore-sections';
import { needsAccount, takeExploreReturn } from '../core/explore-access';
import { useExploreAccess } from '../explore-access-context';
import '../explore.css';
import {
  type ExploreContent,
  groupViewAllHref,
  liveHref,
} from '../core/explore-model';
import { exploreQueryOptions } from '../queries/explore-query';

/**
 * Explore's page: quewd.com's Explore home, video-first, from the live public
 * catalog and portfolio. Every action opens its live quewd.com page. Cached
 * content stays on screen through a failed refetch (FE-48).
 */
export function ExploreView() {
  const query = useQuery(() => exploreQueryOptions());
  const access = useExploreAccess();
  // A visitor sent to Sign up from an item comes back to that item.
  const returnTo = takeExploreReturn();
  let page!: HTMLDivElement;
  /** A live quewd.com page; on the public landing, Sign up first when it needs an account. */
  const openLive = (href: string) => {
    if (access.requireAccount && needsAccount(href)) {
      access.requireAccount(href);
      return;
    }
    openExternalUrl(href);
  };
  return (
    <div
      ref={page}
      class="explore-page @container h-full min-h-0 overflow-y-auto"
      data-explore-scroll=""
    >
      <ExploreHero
        onGenerate={(prompt) =>
          openLive(liveHref(`/studio?prompt=${encodeURIComponent(prompt)}`))
        }
        onRecreate={() => openLive(liveHref('/studio'))}
        onMore={() =>
          page
            .querySelector('[data-testid="explore-portfolio-shorts"]')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
      />
      <Suspense fallback={<ExploreSkeleton />}>
        <Switch>
          <Match when={query.data}>
            {(content) => (
              <ExploreHome content={content()} returnTo={returnTo} />
            )}
          </Match>
          <Match when={query.isPending}>
            <ExploreSkeleton />
          </Match>
          <Match when={query.isError}>
            <EmptyStatePanel
              centered
              graphic={PlanetIcon}
              graphicClass="size-14 text-ink-muted"
              title={t('explore.errorTitle')}
              description={t('explore.errorBody')}
              descriptionClass="mt-1 text-balance"
              actionsClass="mt-5 flex-row @max-sm:flex-row"
              primaryAction={{
                label: query.isFetching
                  ? t('explore.retrying')
                  : t('explore.retry'),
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
      </Suspense>
    </div>
  );
}

/** Scrolls to and focuses the item a visitor picked before signing up. */
export function revealExploreItem(root: ParentNode, href: string): boolean {
  const item = Array.from(
    root.querySelectorAll<HTMLElement>('[data-explore-href]')
  ).find((element) => element.dataset.exploreHref === href);
  if (!item) return false;
  item.scrollIntoView({ block: 'center' });
  item.focus({ preventScroll: true });
  return true;
}

function ExploreHome(props: {
  content: ExploreContent;
  returnTo?: string | null;
}) {
  let main!: HTMLElement;
  onMount(() => {
    if (props.returnTo) revealExploreItem(main, props.returnTo);
  });
  return (
    <main
      ref={main}
      class="mx-auto flex w-full max-w-[1600px] flex-col gap-12 px-4 py-5 touch:px-(--mobile-chrome-gutter) @3xl:px-6 @3xl:py-6"
      data-testid="explore-home"
    >
      <h1 class="sr-only">{t('nav.explore')}</h1>
      <ExploreTopRow tiles={props.content.top} />
      <ExploreServices
        tiles={props.content.services}
        studioHref={liveHref('/studio')}
      />
      <ExploreAskBand connectHref={liveHref('/connect#presets')} />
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
          <ExploreLiveAction
            href={liveHref('/messages')}
            label={t('explore.custom_action')}
            testId="explore-custom-action"
          />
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
