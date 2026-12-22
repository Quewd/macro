import { ListFilterDropdown } from '@app/components/view-shell';
import {
  NavigationPanelActions,
  NavigationPanelSearch,
} from '@app/components/view-shell/NavigationPanelSlots';
import { useNavigationPanelHost } from '@app/components/view-shell/navigation-panel';
import { PanelFilterTrigger } from '@app/components/view-shell/PanelFilterTrigger';
import { ViewCreateButton } from '@app/components/view-shell/ViewCreateButton';
import { openAgentComposer } from '@app/features/agents-view/primitives/open-composer';
import { VideoViewer } from '@app/features/public-site/components/video-viewer';
import {
  creatorHref,
  findItem,
  viewerPoster,
  viewerSource,
} from '@app/features/public-site/core/public-pages-model';
import type { PublicPortfolioItem } from '@app/features/public-site/data/public-data';
import { forgetSignedExplore } from '@app/features/public-site/queries/signed-data';
import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { PullToRefresh } from '@components/app/mobile/PullToRefresh';
import { toast } from '@core/component/Toast/Toast';
import { isNativeStore } from '@core/mobile/isNativeStore';
import { fireAndForget } from '@core/util/fireAndForget';
import { openExternalUrl } from '@core/util/url';
import PlanetIcon from '@phosphor/planet.svg';
import { useNavigate } from '@solidjs/router';
import { useQuery } from '@tanstack/solid-query';
import { EmptyStatePanel } from '@ui';
import { Button } from '@ui/components/Button';
import {
  createMemo,
  createSignal,
  For,
  Match,
  onMount,
  Show,
  Suspense,
  Switch,
} from 'solid-js';
import { createStore } from 'solid-js/store';
import { ExploreFableBand } from '../components/claude-band';
import { ExploreAbout } from '../components/explore-about';
import { ExploreHero, heroAsset } from '../components/explore-hero';
import {
  ExploreCustom,
  ExploreFormatRow,
  ExploreFunnel,
  ExploreLogos,
  ExploreMore,
  ExploreResults,
  ExploreReviews,
  ExploreStudio,
  kindTag,
} from '../components/explore-sections';
import { ExploreOffers } from '../components/offer-posters';
import { ExploreTalentBand } from '../components/talent-band';
import {
  exploreItemKey,
  needsAccount,
  parseExploreItemKey,
  takeExploreReturn,
} from '../core/explore-access';
import {
  type ExploreAccess,
  useExploreAccess,
} from '../explore-access-context';
import { ExploreVideoProvider } from '../explore-video-context';
import '../explore.css';
import {
  type ExploreContent,
  groupViewAllHref,
  HOME_LINKS,
  isSitePath,
  liveHref,
  portfolioKinds,
  STUDIO_HREF,
  searchPortfolio,
  type TileMedia,
  tileMedia,
} from '../core/explore-model';
import { clipKey, type HeroClip } from '../core/hero-catalog';
import { KIND_TAGS } from '../core/home-content';
import { exploreQueryOptions } from '../queries/explore-query';

/** The composer's item key: after Sign up, Explore returns to the composer. */
const GENERATE_KEY = 'generate';

/** The video open over the page. */
interface OpenVideo {
  item: PublicPortfolioItem;
  src: string | null;
  poster: string | null;
  creatorHref: string | null;
  /** The address Share copies; null for a hero clip, which has no page. */
  shareHref: string | null;
}

/** A portfolio video, ready to play. */
function portfolioVideo(item: PublicPortfolioItem): OpenVideo {
  return {
    item,
    src: viewerSource(item, Math.floor(Date.now() / 1000)),
    poster: viewerPoster(item),
    creatorHref: creatorHref(item),
    shareHref: liveHref(`/portfolio?video=${encodeURIComponent(item.slug)}`),
  };
}

/** One of the hero's own files (not a portfolio video), ready to play; every one is vertical. */
function heroVideo(clip: HeroClip, media: TileMedia): OpenVideo {
  return {
    item: {
      id: clipKey(clip),
      slug: clipKey(clip),
      title: clip.title,
      width: 9,
      height: 16,
    },
    src: media.src,
    poster: media.poster,
    creatorHref: null,
    shareHref: null,
  };
}

/**
 * Explore's page: quewd.com's Explore home, video-first, from the live public
 * catalog and portfolio. Every action opens its live quewd.com page. Cached
 * content stays on screen through a failed refetch (FE-48).
 */
export function ExploreView() {
  const query = useQuery(() => exploreQueryOptions());
  const access = useExploreAccess();
  const returnTo = exploreReturnFor(access);
  let page!: HTMLDivElement;
  // Pulled at the top, Explore reads again; unchanged tiles keep their
  // identity (structural sharing), so a playing video keeps playing.
  const [pullTarget, setPullTarget] = createSignal<HTMLDivElement>();
  const navigate = useNavigate();
  const [video, setVideo] = createSignal<OpenVideo | null>(null);
  /** The loaded portfolio; reading a pending query here would suspend the page. */
  const portfolio = () =>
    query.isPending ? [] : (query.data?.portfolio ?? []);
  const heroMedia = (clip: HeroClip): TileMedia | null => {
    if ('video' in clip)
      return { src: heroAsset(clip.video), poster: heroAsset(clip.poster) };
    const item = findItem(portfolio(), clip.slug);
    return item && tileMedia(item);
  };
  const openClip = (clip: HeroClip) => {
    const media = heroMedia(clip);
    if ('slug' in clip) openVideo(clip.slug);
    else if (media) setVideo(heroVideo(clip, media));
  };
  const openVideo = (slug: string) => {
    const item = findItem(portfolio(), slug);
    if (item) setVideo(portfolioVideo(item));
    return item !== null;
  };
  /**
   * One of V2's own pages opens in place; a live quewd.com page in a new tab.
   * On the public landing, Sign up first when the page needs an account.
   */
  const openLive = (href: string) => {
    if (access.requireAccount && needsAccount(href)) {
      access.requireAccount(exploreItemKey(href, 0));
      return;
    }
    if (isSitePath(href)) navigate(href);
    else openExternalUrl(href);
  };
  /**
   * The composer's Generate: signed in, the prompt opens iQ's new-chat
   * composer (the app's own composer) as a draft; signed out, Sign up first.
   */
  const generate = (prompt: string) => {
    if (access.requireAccount) {
      access.requireAccount(exploreItemKey(GENERATE_KEY, 0));
      return;
    }
    const manager = globalSplitManager();
    if (manager) openAgentComposer(manager, false, { draft: prompt });
  };
  const hosted = useNavigationPanelHost();
  const [search, setSearch] = createStore<{ query: string; kinds: string[] }>({
    query: '',
    kinds: [],
  });
  const searching = () =>
    hosted() && (search.query.trim() !== '' || search.kinds.length > 0);
  const clearSearch = () => setSearch({ query: '', kinds: [] });
  const results = createMemo(() =>
    searchPortfolio(portfolio(), {
      query: search.query,
      kinds: search.kinds,
      kindLabel: kindTag,
    })
  );
  return (
    <ExploreVideoProvider
      value={{ open: openVideo, isOpen: () => video() !== null }}
    >
      <Show when={hosted()}>
        <ExplorePanelControls
          portfolio={portfolio()}
          query={search.query}
          kinds={search.kinds}
          onQueryChange={(query) => setSearch('query', query)}
          onKindsChange={(kinds) => setSearch('kinds', kinds)}
          focusResults={() => page.focus({ preventScroll: true })}
          onNew={() => {
            clearSearch();
            page.scrollTo({ top: 0 });
            page
              .querySelector<HTMLElement>('[data-testid="explore-hero-prompt"]')
              ?.focus();
          }}
        />
      </Show>
      <PullToRefresh
        scrollContainer={pullTarget}
        onRefresh={() => {
          forgetSignedExplore();
          return query.refetch({ throwOnError: true });
        }}
      />
      <div
        ref={(el) => {
          page = el;
          setPullTarget(el);
        }}
        tabindex="-1"
        class="explore-page @container h-full min-h-0 overflow-y-auto pb-[var(--mobile-content-inset-bottom,0px)] outline-none"
        data-explore-scroll=""
      >
        <Show when={searching()}>
          <div class="explore-home">
            <ExploreResults tiles={results()} onClear={clearSearch} />
          </div>
        </Show>
        <div class={searching() ? 'hidden' : 'contents'}>
          <ExploreHero
            onGenerate={generate}
            onRecreate={() => openLive(STUDIO_HREF)}
            onOpen={openClip}
            mediaOf={heroMedia}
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
                    onClick: () =>
                      fireAndForget(query.refetch(), 'explore-retry'),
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
          <ExploreAbout />
        </div>
      </div>
      <Show when={video()}>
        {(open) => (
          <VideoViewer
            item={open().item}
            src={open().src}
            poster={open().poster}
            creatorHref={open().creatorHref}
            muted
            actions={
              <VideoActions
                shareHref={open().shareHref}
                onRecreate={() => {
                  setVideo(null);
                  openLive(STUDIO_HREF);
                }}
              />
            }
            onClose={() => setVideo(null)}
          />
        )}
      </Show>
    </ExploreVideoProvider>
  );
}

/** The side panel's Filter, Search and New while Explore is open. */
function ExplorePanelControls(props: {
  portfolio: readonly PublicPortfolioItem[];
  query: string;
  kinds: readonly string[];
  onQueryChange: (query: string) => void;
  onKindsChange: (kinds: string[]) => void;
  focusResults: () => void;
  onNew: () => void;
}) {
  const options = createMemo(() => {
    const held = portfolioKinds(props.portfolio);
    return Object.keys(KIND_TAGS)
      .filter((kind) => held.has(kind))
      .map((kind) => ({ id: kind, label: kindTag(kind) }));
  });
  return (
    <>
      <NavigationPanelActions>
        <ListFilterDropdown
          label={t('explore.filterVideos')}
          customTrigger={
            <PanelFilterTrigger
              label={t('explore.filterVideos')}
              activeCount={props.kinds.length}
            />
          }
          groups={[
            {
              id: 'kind',
              label: t('explore.filterKind'),
              options: options(),
              preserveOrder: true,
            },
          ]}
          isSelected={(_, kind) => props.kinds.includes(kind)}
          selectedIds={() => props.kinds}
          onSelectionChange={(_, kind, selected) => {
            const others = props.kinds.filter((other) => other !== kind);
            props.onKindsChange(selected ? [...others, kind] : others);
          }}
          onClear={() => props.onKindsChange([])}
        />
      </NavigationPanelActions>
      <NavigationPanelSearch
        label={t('explore.searchVideos')}
        value={props.query}
        onValueChange={props.onQueryChange}
        focusResults={props.focusResults}
        hasResults={() => true}
      />
      <ViewCreateButton presentation="panel" onClick={props.onNew} />
    </>
  );
}

/** Under the open video: Recreate, and Share, which copies its link. */
function VideoActions(props: {
  shareHref: string | null;
  onRecreate: () => void;
}) {
  const [copied, setCopied] = createSignal(false);
  return (
    <>
      <Button
        variant="accent"
        finish="key-brand"
        onClick={() => props.onRecreate()}
        data-testid="explore-video-recreate"
      >
        {t('explore.hero_recreate')}
      </Button>
      <Show when={props.shareHref}>
        {(href) => (
          <Button
            variant="accent"
            finish="key"
            onClick={() =>
              navigator.clipboard.writeText(href()).then(
                () => setCopied(true),
                () => toast.failure(t('explore.video_copyFailed'))
              )
            }
            data-testid="explore-video-share"
          >
            {copied() ? t('explore.video_copied') : t('explore.video_share')}
          </Button>
        )}
      </Show>
    </>
  );
}

/**
 * The item a visitor picked before signing up, taken once signed in. The
 * public landing never takes it: Back from Sign up must not use it up.
 */
export function exploreReturnFor(access: ExploreAccess): string | null {
  return access.requireAccount ? null : takeExploreReturn();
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
      <Show when={!isNativeStore()}>
        <ExploreFableBand tiles={props.content.asks} />
        <ExploreStudio
          tiles={props.content.shorts}
          viewAllHref={groupViewAllHref('shorts')}
        />
        <ExploreTalentBand />
        <ExploreReviews />
        <ExploreOffers
          posters={props.content.offers}
          viewAllHref={HOME_LINKS.offersViewAll}
        />
        <ExploreLogos />
        <ExploreFunnel
          media={props.content.funnel}
          href="/services/reelroom/funnel-package"
        />
        <ExploreCustom messageHref={HOME_LINKS.message} />
        <ExploreMore href={HOME_LINKS.more} />
      </Show>
    </main>
  );
}

/** The loaded page's first screen, in place, while the catalog loads. */
function ExploreSkeleton() {
  return (
    <div class="explore-home" aria-busy="true">
      <div class="flex gap-5 overflow-hidden">
        <For each={[0, 1, 2, 3]}>
          {() => (
            <div class="skeleton-shimmer aspect-video w-[min(512px,82%)] shrink-0 rounded-2xl bg-skeleton" />
          )}
        </For>
      </div>
      <div class="grid grid-cols-2 gap-2 @3xl:grid-cols-5">
        <For each={[0, 1, 2, 3, 4]}>
          {() => (
            <div class="skeleton-shimmer aspect-[9/16] rounded-xl bg-skeleton" />
          )}
        </For>
      </div>
    </div>
  );
}
