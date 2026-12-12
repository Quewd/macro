import { t } from '@app/lib/i18n';
import { QuewdWordmark } from '@components/app/sidebar-next/quewd-icons';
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
  isSitePath,
  type OfferPoster,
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
import { LoopVideo } from './loop-video';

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
function homeAsset(file: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
  return `${base}explore/home/${file}`;
}

/** The design's section heading: a blue capital title over one white line. */
function HomeHeading(props: { id?: string; title: string; body?: string }) {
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
function HomeAction(props: {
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
    track?.scrollBy({ left: direction * 446 * 2, behavior: 'smooth' });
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
              <LiveLink
                href={tile.href}
                label={`${topRowLabel(tile)} · ${tile.client}`}
                testId="explore-top-card"
              >
                <LoopVideo src={tile.media.src} poster={tile.media.poster} />
              </LiveLink>
            </li>
          )}
        </For>
        <For each={props.more}>
          {(tile) => (
            <li>
              <LiveLink
                href={tile.href}
                label={tile.title}
                testId="explore-top-card"
              >
                <LoopVideo src={tile.media.src} poster={tile.media.poster} />
              </LiveLink>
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

/** The Claude band: Fable 5.2 with the Quewd MCP. */
export function ExploreFableBand(props: {
  connectHref: string;
  presetsHref: string;
}) {
  return (
    <section
      class="home-fable"
      aria-labelledby="explore-fable-title"
      data-testid="explore-ask-band"
    >
      <h2 id="explore-fable-title">
        <span>{t('explore.fable_claude')}</span>
        <ClaudeSpark />
        <span>{t('explore.fable_model')}</span>
      </h2>
      <p>{t('explore.fable_with')}</p>
      <div class="home-actions">
        <HomeAction
          href={props.connectHref}
          label={t('explore.fable_connect')}
          testId="explore-ask-connect"
        />
        <HomeAction
          href={props.presetsHref}
          label={t('explore.fable_useCases')}
          testId="explore-ask-prompt"
          white
        />
      </div>
    </section>
  );
}

/** Claude's spark, in its own colour, as the design draws it. */
function ClaudeSpark() {
  return (
    <svg class="fable-spark" viewBox="0 0 100 100" aria-hidden="true">
      <For each={Array.from({ length: 12 }, (_, i) => i * 30)}>
        {(angle) => (
          <rect
            x="46"
            y="4"
            width="8"
            height="46"
            rx="4"
            transform={`rotate(${angle} 50 50)`}
          />
        )}
      </For>
    </svg>
  );
}

const kindTag = (kind: string) => {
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
                <LiveLink
                  href={tile.href}
                  label={tile.title}
                  testId="explore-portfolio-tile"
                >
                  <LoopVideo src={tile.media.src} poster={tile.media.poster} />
                  <Show when={kindTag(tile.kind)}>
                    {(tag) => <span class="home-tag">{tag()}</span>}
                  </Show>
                </LiveLink>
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

/** Talent signup: the big band that sends creators to apply. */
export function ExploreTalentBand(props: { href: string }) {
  return (
    <section
      class="home-talent"
      aria-labelledby="explore-talent-title"
      data-testid="explore-talent-band"
    >
      <QuewdWordmark word="quewd" class="home-talent-mark" />
      <h2 id="explore-talent-title">{t('explore.talent_eyebrow')}</h2>
      <p>{t('explore.talent_body')}</p>
      <HomeAction
        href={props.href}
        label={t('explore.talent_action')}
        testId="explore-talent-apply"
      />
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

const offerName = (poster: OfferPoster) => t(`explore.offers_${poster.key}`);

/** "Quewd offers": the twelve service posters, each opening its live gig. */
export function ExploreOffers(props: {
  posters: readonly OfferPoster[];
  viewAllHref: string;
}) {
  return (
    <section
      class="home-offers"
      aria-labelledby="explore-offers-title"
      data-testid="explore-offers"
    >
      <HomeHeading
        id="explore-offers-title"
        title={t('explore.offers_title')}
        body={t('explore.offers_body')}
      />
      <div class="home-fade">
        <ul>
          <For each={props.posters}>
            {(poster) => (
              <li>
                <LiveLink
                  href={poster.href}
                  label={offerName(poster)}
                  testId="explore-offer-poster"
                >
                  <img
                    src={poster.art}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                </LiveLink>
              </li>
            )}
          </For>
        </ul>
      </div>
      <div class="home-fade-action">
        <HomeAction
          href={props.viewAllHref}
          label={t('explore.viewAll')}
          testId="explore-offers-view-all"
          arrow
        />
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
export function ExploreFunnel(props: {
  ads: readonly PortfolioTile[];
  vsl?: PortfolioTile;
  thanks?: PortfolioTile;
  href: string;
}) {
  return (
    <section
      class="home-funnel"
      aria-labelledby="explore-funnel-title"
      data-testid="explore-funnel"
    >
      <h2 id="explore-funnel-title">{t('explore.funnel_title')}</h2>
      <p>{t('explore.funnel_body')}</p>
      <HomeAction
        href={props.href}
        label={t('explore.funnel_action')}
        testId="explore-funnel-cta"
      />
      <div class="funnel-flow">
        <figure class="funnel-ads">
          <ul>
            <For each={props.ads}>
              {(tile) => (
                <li>
                  <LoopVideo src={tile.media.src} poster={tile.media.poster} />
                </li>
              )}
            </For>
          </ul>
          <figcaption>{t('explore.funnel_ads')}</figcaption>
        </figure>
        <Show when={props.vsl}>
          {(tile) => (
            <figure class="funnel-vsl">
              <span class="funnel-frame">
                <LoopVideo
                  src={tile().media.src}
                  poster={tile().media.poster}
                />
              </span>
              <figcaption>{t('explore.funnel_vsl')}</figcaption>
            </figure>
          )}
        </Show>
        <span class="funnel-call">{t('explore.funnel_call')}</span>
        <Show when={props.thanks}>
          {(tile) => (
            <figure class="funnel-thanks">
              <span class="funnel-frame">
                <LoopVideo
                  src={tile().media.src}
                  poster={tile().media.poster}
                />
              </span>
              <figcaption>{t('explore.funnel_thanks')}</figcaption>
            </figure>
          )}
        </Show>
      </div>
    </section>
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
