import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { openExternalUrl } from '@core/util/url';
import PlanetIcon from '@phosphor/planet.svg';
import { useQuery } from '@tanstack/solid-query';
import { EmptyStatePanel } from '@ui';
import { For, Match, onMount, Suspense, Switch } from 'solid-js';
import { ExploreHero } from '../components/explore-hero';
import {
  ExploreCustom,
  ExploreFableBand,
  ExploreFormatRow,
  ExploreFunnel,
  ExploreLogos,
  ExploreMore,
  ExploreOffers,
  ExploreReviews,
  ExploreStudio,
  ExploreTalentBand,
} from '../components/explore-sections';
import {
  exploreItemKey,
  needsAccount,
  parseExploreItemKey,
  takeExploreReturn,
} from '../core/explore-access';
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
      access.requireAccount(exploreItemKey(href, 0));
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
export function revealExploreItem(root: ParentNode, key: string): boolean {
  const parsed = parseExploreItemKey(key);
  if (!parsed) return false;
  const item = Array.from(
    root.querySelectorAll<HTMLElement>('[data-explore-href]')
  ).filter((element) => element.dataset.exploreHref === parsed.href)[
    parsed.nth
  ];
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
    <main ref={main} class="explore-home" data-testid="explore-home">
      <h1 class="sr-only">{t('nav.explore')}</h1>
      <ExploreFormatRow top={props.content.top} more={props.content.content} />
      <ExploreFableBand
        connectHref={liveHref('/connect')}
        presetsHref={liveHref('/connect#presets')}
      />
      <ExploreStudio
        tiles={props.content.shorts}
        viewAllHref={groupViewAllHref('shorts')}
      />
      <ExploreTalentBand href={liveHref('/talent/apply')} />
      <ExploreReviews />
      <ExploreOffers
        posters={props.content.offers}
        viewAllHref={liveHref('/explore/everything')}
      />
      <ExploreLogos />
      <ExploreFunnel
        ads={props.content.shorts.slice(0, 10)}
        vsl={props.content.content[0]}
        thanks={props.content.shorts[10]}
        href={liveHref('/services/reelroom/funnel-package')}
      />
      <ExploreCustom messageHref={liveHref('/messages')} />
      <ExploreMore href={liveHref('/explore/everything')} />
    </main>
  );
}

/** The loaded page's first screen, in place, while the catalog loads. */
function ExploreSkeleton() {
  return (
    <div class="explore-home" aria-busy="true">
      <div class="flex gap-3.5 overflow-hidden px-5">
        <For each={[0, 1, 2, 3]}>
          {() => (
            <div class="skeleton-shimmer aspect-video w-[min(432px,82%)] shrink-0 rounded-2xl bg-skeleton" />
          )}
        </For>
      </div>
      <div class="grid grid-cols-2 gap-3.5 px-5 @3xl:grid-cols-5">
        <For each={[0, 1, 2, 3, 4]}>
          {() => (
            <div class="skeleton-shimmer aspect-[9/16] rounded-2xl bg-skeleton" />
          )}
        </For>
      </div>
    </div>
  );
}
