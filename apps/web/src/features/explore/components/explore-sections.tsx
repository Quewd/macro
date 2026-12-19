import { t } from '@app/lib/i18n';
import { isNativeStore } from '@core/mobile/isNativeStore';
import { openExternalUrl } from '@core/util/url';
import ArrowRightIcon from '@phosphor/arrow-right.svg';
import ArrowUpRightIcon from '@phosphor/arrow-up-right.svg';
import CaretDownIcon from '@phosphor/caret-down.svg';
import CaretLeftIcon from '@phosphor/caret-left.svg';
import CaretRightIcon from '@phosphor/caret-right.svg';
import StarIcon from '@phosphor-fill/star-fill.svg';
import { A } from '@solidjs/router';
import { Button } from '@ui/components/Button';
import { For, type JSXElement, Show } from 'solid-js';
import { exploreItemKey, needsAccount } from '../core/explore-access';
import {
  type FunnelMedia,
  isSitePath,
  type PortfolioGroup,
  type PortfolioTile,
  type TopRowTile,
} from '../core/explore-model';
import {
  CLIENT_LOGOS,
  CLIENT_REVIEWS,
  FAQ_KEYS,
  kindTagOf,
  REVIEW_SUMMARY,
  reviewInitials,
} from '../core/home-content';
import { useExploreAccess } from '../explore-access-context';
import { ExploreVideoTile } from './explore-video-tile';
import { FunnelBanner } from './funnel/funnel-banner';

/**
 * Opens one of V2's own public pages (portfolio, service listings) in place,
 * or a live quewd.com page V2 does not have yet in a new tab (the system
 * browser in the app). On the public landing, a page that needs an account
 * opens Sign up instead.
 */
export function LiveLink(props: {
  href: string;
  class?: string;
  label?: string;
  testId?: string;
  children: JSXElement;
}) {
  const access = useExploreAccess();
  /** Sends a signed-out visitor to Sign up for an item that needs an account. */
  const gate = (event: MouseEvent & { currentTarget: HTMLAnchorElement }) => {
    const requireAccount = access.requireAccount;
    if (!requireAccount || !needsAccount(props.href)) return false;
    const nth = Array.from(
      document.querySelectorAll<HTMLElement>('[data-explore-href]')
    )
      .filter((element) => element.dataset.exploreHref === props.href)
      .indexOf(event.currentTarget);
    requireAccount(exploreItemKey(props.href, Math.max(nth, 0)));
    return true;
  };
  return (
    <Show
      when={!isSitePath(props.href)}
      fallback={
        <A
          href={props.href}
          class={props.class}
          aria-label={props.label}
          data-testid={props.testId}
          data-explore-href={props.href}
        >
          {props.children}
        </A>
      }
    >
      <a
        href={props.href}
        target="_blank"
        rel="noopener noreferrer"
        class={props.class}
        aria-label={props.label}
        data-testid={props.testId}
        data-explore-href={props.href}
        onAuxClick={(event) => {
          // A middle click on an item that needs an account opens Sign up too.
          if (event.button === 1 && gate(event)) event.preventDefault();
        }}
        onClick={(event) => {
          if (gate(event)) {
            event.preventDefault();
            return;
          }
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.button !== 0
          )
            return;
          event.preventDefault();
          openExternalUrl(props.href);
        }}
      >
        {props.children}
      </a>
    </Show>
  );
}

/** A file served from `public/explore/home/`. */
export function homeAsset(file: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
  return `${base}explore/home/${file}`;
}

/** The design's section heading: a blue capital title over one white line. */
export function HomeHeading(props: {
  id?: string;
  title: string;
  body?: string;
}) {
  return (
    <div class="home-heading">
      <h2 id={props.id}>{props.title}</h2>
      <Show when={props.body}>
        <p>{props.body}</p>
      </Show>
    </div>
  );
}

/** A glass-blue call to action that opens a live page. */
export function HomeAction(props: {
  href: string;
  label: string;
  testId?: string;
  white?: boolean;
  arrow?: boolean;
}) {
  return (
    <Button
      as={LiveLink}
      href={props.href}
      testId={props.testId}
      variant="accent"
      finish={props.white ? 'key-white' : 'key-brand'}
      keySize="lg"
    >
      {props.label}
      <Show when={props.arrow}>
        <ArrowUpRightIcon />
      </Show>
    </Button>
  );
}

const topRowLabel = (tile: TopRowTile) => t(`explore.topRow_${tile.service}`);

/** The first row: 16:9 loops of the work, edge to edge, scrolling sideways. */
export function ExploreFormatRow(props: {
  top: readonly TopRowTile[];
  more: readonly PortfolioTile[];
}) {
  let track: HTMLUListElement | undefined;
  const scroll = (direction: 1 | -1) =>
    track?.scrollBy({ left: direction * 532 * 2, behavior: 'smooth' });
  return (
    <section
      aria-label={t('explore.featuredVideos')}
      class="home-format-row"
      data-testid="explore-top-row"
    >
      <ul ref={track}>
        <For each={props.top}>
          {(tile) => (
            <li>
              <ExploreVideoTile
                tile={tile}
                label={
                  isNativeStore()
                    ? topRowLabel(tile)
                    : `${topRowLabel(tile)} · ${tile.client}`
                }
                testId="explore-top-card"
              />
            </li>
          )}
        </For>
        <For each={props.more}>
          {(tile) => (
            <li>
              <ExploreVideoTile
                tile={tile}
                label={isNativeStore() ? kindTag(tile.kind) : tile.title}
                testId="explore-top-card"
              />
            </li>
          )}
        </For>
      </ul>
      <Button
        variant="accent"
        finish="key"
        keySize="round"
        class="row-arrow absolute hidden @3xl:inline-flex"
        data-side="previous"
        aria-label={t('explore.scrollLeft')}
        onClick={() => scroll(-1)}
      >
        <CaretLeftIcon />
      </Button>
      <Button
        variant="accent"
        finish="key"
        keySize="round"
        class="row-arrow absolute hidden @3xl:inline-flex"
        data-side="next"
        aria-label={t('explore.scrollRight')}
        onClick={() => scroll(1)}
      >
        <CaretRightIcon />
      </Button>
    </section>
  );
}

export const kindTag = (kind: string) => {
  const tag = kindTagOf(kind);
  return tag ? t(`explore.kind_${tag}`) : '';
};

/** Quewd Studio: the vertical work, five across, with its kind as a tag. */
export function ExploreStudio(props: {
  tiles: readonly PortfolioTile[];
  viewAllHref: string;
}) {
  return (
    <section
      class="home-studio"
      aria-labelledby="explore-studio-title"
      data-testid="explore-portfolio-shorts"
    >
      <HomeHeading
        id="explore-studio-title"
        title={t('explore.shorts_title')}
        body={t('explore.shorts_body')}
      />
      <div class="home-fade">
        <ul>
          <For each={props.tiles}>
            {(tile) => (
              <li>
                <ExploreVideoTile
                  tile={tile}
                  label={tile.title}
                  testId="explore-portfolio-tile"
                  tag={kindTag(tile.kind)}
                />
              </li>
            )}
          </For>
        </ul>
      </div>
      <div class="home-fade-action">
        <HomeAction
          href={props.viewAllHref}
          label={t('explore.viewAll')}
          arrow
        />
      </div>
    </section>
  );
}

/** The videos a search or filter found: the vertical ones, then the wide. */
export function ExploreResults(props: {
  tiles: Record<PortfolioGroup, readonly PortfolioTile[]>;
  onClear: () => void;
}) {
  const Tiles = (group: {
    tiles: readonly PortfolioTile[];
    wide?: boolean;
  }) => (
    <Show when={group.tiles.length > 0}>
      <ul data-wide={group.wide ? '' : undefined}>
        <For each={group.tiles}>
          {(tile) => (
            <li>
              <ExploreVideoTile
                tile={tile}
                label={tile.title}
                testId="explore-result-tile"
                tag={kindTag(tile.kind)}
              />
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
  return (
    <section
      class="home-studio"
      data-results=""
      aria-label={t('explore.searchResults')}
      data-testid="explore-results"
    >
      <Show
        when={props.tiles.shorts.length + props.tiles.content.length > 0}
        fallback={
          <div class="flex flex-col items-center gap-3 py-24 text-center text-sm text-ink-muted">
            <span>{t('explore.noMatches')}</span>
            <Button variant="secondary" size="sm" onClick={props.onClear}>
              {t('explore.clearSearch')}
            </Button>
          </div>
        }
      >
        <Tiles tiles={props.tiles.shorts} />
        <Tiles tiles={props.tiles.content} wide />
      </Show>
    </section>
  );
}

/** The Fiverr rating and a slow, endless strip of client reviews. */
export function ExploreReviews() {
  return (
    <section
      class="home-reviews"
      aria-labelledby="explore-reviews-title"
      data-testid="explore-reviews"
    >
      <h2 id="explore-reviews-title" class="sr-only">
        {t('explore.reviews_title')}
      </h2>
      <p class="home-rating">
        <span class="home-stars" aria-hidden="true">
          <For each={[0, 1, 2, 3, 4]}>{() => <StarIcon />}</For>
        </span>
        <span>
          {t('explore.reviews_rated', { rating: REVIEW_SUMMARY.rating })}
        </span>
        <strong>{t('explore.reviews_excellent')}</strong>
        <span class="text-ink-muted">
          {t('explore.reviews_count', { count: REVIEW_SUMMARY.count })}
        </span>
      </p>
      <div class="home-marquee">
        <ul>
          <For each={[...CLIENT_REVIEWS, ...CLIENT_REVIEWS]}>
            {(review, index) => (
              <li aria-hidden={index() >= CLIENT_REVIEWS.length || undefined}>
                <span class="home-stars" aria-hidden="true">
                  <For each={[0, 1, 2, 3, 4]}>{() => <StarIcon />}</For>
                </span>
                <blockquote>{review.excerpt}</blockquote>
                <span class="home-reviewer">
                  <span aria-hidden="true">{reviewInitials(review.name)}</span>
                  {review.name}
                </span>
              </li>
            )}
          </For>
        </ul>
      </div>
    </section>
  );
}

/** The client logos, drifting sideways. */
export function ExploreLogos() {
  return (
    <section
      class="home-logos"
      aria-labelledby="explore-logos-title"
      data-testid="explore-logos"
    >
      <h2 id="explore-logos-title">{t('explore.logos_title')}</h2>
      <div class="home-marquee">
        <ul>
          <For each={[...CLIENT_LOGOS, ...CLIENT_LOGOS]}>
            {(logo, index) => (
              <li aria-hidden={index() >= CLIENT_LOGOS.length || undefined}>
                <img
                  src={homeAsset(logo.file)}
                  alt={logo.name}
                  loading="lazy"
                />
              </li>
            )}
          </For>
        </ul>
      </div>
    </section>
  );
}

/** Full Funnel: ten ads into a sales letter into a thank-you video, one order. */
export function ExploreFunnel(props: { media: FunnelMedia; href: string }) {
  return (
    <FunnelBanner
      media={props.media}
      action={
        <HomeAction
          href={props.href}
          label={t('explore.funnel_action')}
          testId="explore-funnel-cta"
        />
      }
    />
  );
}

/** Custom work on the left; the FAQ on the right. */
export function ExploreCustom(props: { messageHref: string }) {
  return (
    <section
      class="home-custom"
      aria-labelledby="explore-custom-title"
      data-testid="explore-custom"
    >
      <div>
        <p>{t('explore.custom_eyebrow')}</p>
        <h2 id="explore-custom-title">{t('explore.custom_title')}</h2>
        <p>{t('explore.custom_body')}</p>
        <HomeAction
          href={props.messageHref}
          label={t('explore.custom_action')}
          testId="explore-custom-action"
        />
      </div>
      <div class="home-faq" data-testid="explore-faq">
        <For each={FAQ_KEYS}>
          {(key) => (
            <details name="explore-faq">
              <summary>
                {t(`explore.faq_${key}_q`)}
                <CaretDownIcon />
              </summary>
              <p>{t(`explore.faq_${key}_a`)}</p>
            </details>
          )}
        </For>
      </div>
    </section>
  );
}

/** The page's last key: everything on quewd.com. */
export function ExploreMore(props: { href: string }) {
  return (
    <div class="home-more">
      <Button
        as={LiveLink}
        href={props.href}
        testId="explore-more"
        variant="accent"
        finish="key"
        keySize="lg"
      >
        {t('explore.more')}
        <ArrowRightIcon />
      </Button>
    </div>
  );
}
