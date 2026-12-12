import { LoopVideo } from '@app/features/explore/components/loop-video';
import { t } from '@app/lib/i18n';
import { useIsAuthenticated } from '@core/auth';
import CheckIcon from '@phosphor/check.svg';
import SealCheckIcon from '@phosphor-fill/seal-check-fill.svg';
import StarIcon from '@phosphor-fill/star-fill.svg';
import { A } from '@solidjs/router';
import { buttonClasses } from '@ui';
import { Avatar } from '@ui/components/Avatar';
import { Button } from '@ui/components/Button';
import { Tabs } from '@ui/components/Tabs';
import {
  createMemo,
  createResource,
  createSignal,
  For,
  Show,
  Suspense,
} from 'solid-js';
import { VideoGrid } from '../components/video-grid';
import {
  featuredTiles,
  findListing,
  type ListingTier,
  listingTiers,
  reviewsForListing,
} from '../core/public-pages-model';
import { avatarFile } from '../data/poster-art';
import {
  loadListings,
  loadProfiles,
  loadReviews,
  type ReviewSummary,
} from '../data/public-data';
import { NotFoundPanel } from '../not-found-panel';
import { usePageTitle } from '../page-title';
import { PublicSitePage } from '../public-site-page';
import { loadSignedPortfolio } from '../queries/signed-data';

const REVIEW_PAGE = 12;
/** The marketplace store's one seller (quewd.com `GET /api/commerce/seller`). */
const SELLER_HANDLE = 'ericgrundhoefer';

function Stars(props: { rating: number; class?: string }) {
  return (
    <span
      class="flex text-accent"
      role="img"
      aria-label={t('publicSite.listing_stars', { rating: props.rating })}
    >
      <For each={[1, 2, 3, 4, 5]}>
        {(step) => (
          <StarIcon
            class={props.class ?? 'size-4'}
            style={{ opacity: step <= Math.round(props.rating) ? 1 : 0.25 }}
          />
        )}
      </For>
    </span>
  );
}

function TierCard(props: {
  store: string;
  listing: string;
  tiers: ListingTier[];
  seller: string;
  summary: ReviewSummary;
}) {
  const isAuthenticated = useIsAuthenticated();
  const [selected, setSelected] = createSignal(props.tiers[0]?.key ?? '');
  const tier = () =>
    props.tiers.find((entry) => entry.key === selected()) ?? props.tiers[0];
  return (
    <section
      class="flex flex-col gap-4 rounded-xl border border-edge-muted bg-panel p-4"
      data-testid="listing-packages"
    >
      <div class="flex items-center gap-2">
        <Avatar size="lg">
          <Avatar.Image src={avatarFile(SELLER_HANDLE) ?? ''} alt="" />
          <Avatar.Fallback>{props.seller.slice(0, 1)}</Avatar.Fallback>
        </Avatar>
        <div class="flex min-w-0 flex-col">
          <span class="truncate font-semibold text-ink text-sm">
            {props.seller}
          </span>
          <span class="flex items-center gap-1 text-ink-muted text-xs">
            <StarIcon class="size-3 text-accent" />
            {t('publicSite.listing_rating', {
              rating: props.summary.rating,
              count: props.summary.reviewCount,
              source: props.summary.source,
            })}
          </span>
        </div>
        <Show when={props.summary.topRated}>
          <span class="ml-auto flex items-center gap-1 rounded-full bg-accent-bg px-2 py-0.5 text-accent text-xs">
            <SealCheckIcon class="size-3.5" />
            {t('publicSite.listing_topRated')}
          </span>
        </Show>
      </div>
      <Show when={props.tiers.length > 1}>
        <Tabs
          aria-label={t('publicSite.listing_packages')}
          fullWidth
          touch="segmented"
          options={props.tiers.map((entry) => ({
            value: entry.key,
            label: entry.label,
          }))}
          value={selected()}
          onChange={setSelected}
        />
      </Show>
      <Show when={tier()}>
        {(current) => (
          <div class="flex flex-col gap-3" data-testid="listing-tier">
            <div class="flex items-baseline justify-between gap-3">
              <span class="font-semibold text-ink">
                {current().summary || current().label}
              </span>
              <span
                class="font-bold text-2xl text-ink"
                data-testid="listing-price"
              >
                {current().price}
              </span>
            </div>
            <ul class="flex flex-col gap-1.5 text-sm">
              <For each={current().deliverables}>
                {(item) => (
                  <li class="flex items-center gap-2 text-ink">
                    <CheckIcon class="size-4 shrink-0 text-accent" />
                    {item}
                  </li>
                )}
              </For>
            </ul>
            <Show when={current().deliveryDays !== null}>
              <p class="text-ink-muted text-xs">
                {t('publicSite.listing_delivery', {
                  days: current().deliveryDays ?? 0,
                })}
                <Show when={current().revisions !== null}>
                  {' · '}
                  {t('publicSite.listing_revisions', {
                    count: current().revisions ?? 0,
                  })}
                </Show>
              </p>
            </Show>
            <Show when={current().wordPricing}>
              {(words) => (
                <p class="text-ink-muted text-xs">
                  {t('publicSite.listing_words', {
                    included: words().includedWords,
                    price: words().pricePerIncrement,
                    step: words().wordsPerIncrement,
                  })}
                </p>
              )}
            </Show>
          </div>
        )}
      </Show>
      <Show
        when={isAuthenticated() === true}
        fallback={
          <A
            href="/signup"
            class={buttonClasses({
              variant: 'accent',
              size: 'lg',
              class: 'quewd-send-blue w-full',
            })}
            data-testid="listing-sign-up"
          >
            {t('publicSite.listing_signUpToOrder')}
          </A>
        }
      >
        <A
          href={`/app/checkout/${encodeURIComponent(props.store)}/${encodeURIComponent(props.listing)}?package=${encodeURIComponent(tier()?.key ?? '')}`}
          class={buttonClasses({
            variant: 'accent',
            size: 'lg',
            class: 'quewd-send-blue w-full',
          })}
          data-testid="listing-continue"
        >
          {t('publicSite.listing_continue')}
        </A>
      </Show>
    </section>
  );
}

/**
 * quewd.com/services/<store>/<listing> in V2: the listing's video, its
 * packages, description, license rights, reviews and portfolio, from V2's
 * own data. Continue opens checkout (sign-up when signed out).
 */
export function ListingRoutePage(props: { store: string; listing: string }) {
  const [data] = createResource(async () => {
    const [listings, portfolio, reviews, profiles] = await Promise.all([
      loadListings(),
      loadSignedPortfolio(),
      loadReviews(),
      loadProfiles(),
    ]);
    const seller =
      profiles.find((profile) => profile.handle === SELLER_HANDLE)?.name ?? '';
    return { listings, portfolio, reviews, seller };
  });
  const listing = createMemo(() => {
    const loaded = data();
    return loaded
      ? findListing(loaded.listings, props.store, props.listing)
      : undefined;
  });
  const [shown, setShown] = createSignal(REVIEW_PAGE);
  usePageTitle(() => listing()?.title);

  return (
    <PublicSitePage testId="public-listing">
      <Suspense
        fallback={
          <div class="mx-auto w-full max-w-6xl px-4 pt-8">
            <div class="skeleton-shimmer aspect-video rounded-xl bg-skeleton" />
          </div>
        }
      >
        <Show when={listing() !== undefined}>
          <Show when={listing()} fallback={<NotFoundPanel />}>
            {(current) => {
              const loaded = () => data();
              const tiles = () =>
                featuredTiles(current(), loaded()?.portfolio ?? []);
              const hero = () =>
                tiles().find((tile) => !tile.tall) ?? tiles()[0];
              const reviewed = () =>
                reviewsForListing(
                  loaded()?.reviews.reviews ?? [],
                  current().listingSlug
                );
              const reviews = () => reviewed().reviews;
              const tiers = () => listingTiers(current());
              const rights = () =>
                tiers().find((tier) => tier.usageRights)?.usageRights ?? null;
              return (
                <div class="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 px-4 pt-6 pb-16 touch:px-(--mobile-chrome-gutter) @4xl:grid-cols-[minmax(0,1fr)_22rem] @4xl:grid-rows-[auto_1fr] @4xl:px-8 @4xl:pt-10">
                  <div class="flex min-w-0 flex-col gap-3 @4xl:col-start-1 @4xl:row-start-1">
                    <h1
                      class="font-bold text-2xl text-ink @3xl:text-3xl"
                      data-testid="listing-title"
                    >
                      {current().title}
                    </h1>
                    <Show when={hero()}>
                      {(tile) => (
                        <A
                          href={tile().href}
                          class="relative block aspect-video overflow-hidden rounded-xl bg-skeleton"
                          data-testid="listing-hero"
                        >
                          <LoopVideo
                            src={tile().media.src}
                            poster={tile().media.poster}
                            class={tile().tall ? 'object-contain' : undefined}
                          />
                        </A>
                      )}
                    </Show>
                  </div>
                  <div class="@4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1">
                    <div class="@4xl:sticky @4xl:top-6">
                      <Show when={loaded()?.reviews.summary}>
                        {(summary) => (
                          <TierCard
                            store={props.store}
                            listing={props.listing}
                            tiers={tiers()}
                            seller={loaded()?.seller ?? ''}
                            summary={summary()}
                          />
                        )}
                      </Show>
                    </div>
                  </div>
                  <div class="flex min-w-0 flex-col gap-8 @4xl:col-start-1 @4xl:row-start-2">
                    <section class="flex flex-col gap-2">
                      <h2 class="font-semibold text-ink text-lg">
                        {t('publicSite.listing_description')}
                      </h2>
                      <p
                        class="whitespace-pre-line text-ink-muted text-sm leading-relaxed"
                        data-testid="listing-description"
                      >
                        {current().description}
                      </p>
                    </section>
                    <Show when={rights()}>
                      {(text) => (
                        <section class="flex flex-col gap-2">
                          <h2 class="font-semibold text-ink text-lg">
                            {t('publicSite.listing_rights')}
                          </h2>
                          <p class="text-ink-muted text-sm leading-relaxed">
                            {text()}
                          </p>
                        </section>
                      )}
                    </Show>
                    <Show when={loaded()?.reviews.summary}>
                      {(summary) => (
                        <section
                          class="flex flex-col gap-4"
                          data-testid="listing-reviews"
                        >
                          <h2 class="font-semibold text-ink text-lg">
                            {reviewed().ownListing
                              ? t('publicSite.listing_reviews')
                              : t('publicSite.listing_sellerReviews', {
                                  name: loaded()?.seller ?? '',
                                })}
                          </h2>
                          <div class="flex flex-col gap-1">
                            <span class="font-bold text-4xl text-ink">
                              {summary().rating}
                            </span>
                            <Stars rating={summary().rating} />
                            <span class="text-ink-muted text-xs">
                              {t('publicSite.listing_ratingCount', {
                                count: summary().reviewCount,
                                source: summary().source,
                              })}
                            </span>
                          </div>
                          <ul class="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
                            <For each={reviews().slice(0, shown())}>
                              {(review) => (
                                <li
                                  class="flex flex-col gap-2 rounded-lg border border-edge-muted p-3"
                                  data-testid="listing-review"
                                >
                                  <Stars
                                    rating={review.rating}
                                    class="size-3.5"
                                  />
                                  <p class="text-ink text-sm">
                                    {review.excerpt}
                                  </p>
                                  <span class="text-ink-muted text-xs">
                                    {review.name}
                                  </span>
                                </li>
                              )}
                            </For>
                          </ul>
                          <div class="flex items-center gap-3">
                            <Show when={shown() < reviews().length}>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setShown((n) => n + REVIEW_PAGE)}
                                data-testid="listing-more-reviews"
                              >
                                {t('publicSite.listing_moreReviews')}
                              </Button>
                            </Show>
                            <span class="text-ink-muted text-xs">
                              {t('publicSite.listing_showing', {
                                shown: Math.min(shown(), reviews().length),
                                total: reviews().length,
                              })}
                            </span>
                          </div>
                        </section>
                      )}
                    </Show>
                    <Show when={tiles().length > 0}>
                      <section class="flex flex-col gap-4">
                        <div class="flex flex-col gap-1">
                          <h2 class="font-semibold text-ink text-lg">
                            {t('publicSite.listing_portfolio')}
                          </h2>
                          <p class="text-ink-muted text-sm">
                            {t('publicSite.listing_portfolioBody')}
                          </p>
                        </div>
                        <VideoGrid
                          tiles={tiles()
                            .filter((tile) => tile.tall)
                            .slice(0, 10)}
                          tall
                          testId="listing-portfolio"
                        />
                      </section>
                    </Show>
                  </div>
                </div>
              );
            }}
          </Show>
        </Show>
      </Suspense>
    </PublicSitePage>
  );
}
