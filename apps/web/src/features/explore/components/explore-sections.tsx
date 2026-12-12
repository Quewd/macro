import { t } from '@app/lib/i18n';
import { openExternalUrl } from '@core/util/url';
import ArrowUpRightIcon from '@phosphor/arrow-up-right.svg';
import CaretLeftIcon from '@phosphor/caret-left.svg';
import CaretRightIcon from '@phosphor/caret-right.svg';
import { Button } from '@ui/components/Button';
import { cn } from '@ui/utils/classname';
import { For, type JSXElement, Show } from 'solid-js';
import { needsAccount } from '../core/explore-access';
import {
  ASK_PROMPTS,
  type AskKey,
  formatUsd,
  type OfferPoster,
  type PortfolioTile,
  type ServiceTile,
  type TopRowTile,
} from '../core/explore-model';
import { useExploreAccess } from '../explore-access-context';
import { LoopVideo } from './loop-video';

/**
 * Opens a live quewd.com page in a new tab, or the system browser in the app.
 * On the public landing, a page that needs an account opens Sign up instead.
 */
export function LiveLink(props: {
  href: string;
  class?: string;
  label?: string;
  testId?: string;
  children: JSXElement;
}) {
  const access = useExploreAccess();
  return (
    <a
      href={props.href}
      target="_blank"
      rel="noopener noreferrer"
      class={props.class}
      aria-label={props.label}
      data-testid={props.testId}
      data-explore-href={props.href}
      onClick={(event) => {
        const requireAccount = access.requireAccount;
        if (requireAccount && needsAccount(props.href)) {
          event.preventDefault();
          requireAccount(props.href);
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
  );
}

function SectionHeading(props: {
  title: string;
  body?: string;
  viewAllHref?: string;
}) {
  return (
    <div class="flex items-end justify-between gap-4">
      <div class="flex min-w-0 flex-col gap-1">
        <h2 class="font-bold text-ink text-lg uppercase tracking-wide">
          {props.title}
        </h2>
        <Show when={props.body}>
          <p class="text-ink-muted text-sm">{props.body}</p>
        </Show>
      </div>
      <Show when={props.viewAllHref}>
        {(href) => (
          <Button
            as={LiveLink}
            href={href()}
            variant="ghost"
            size="sm"
            class="shrink-0"
          >
            {t('explore.viewAll')}
          </Button>
        )}
      </Show>
    </div>
  );
}

const topRowLabel = (tile: TopRowTile) => t(`explore.topRow_${tile.service}`);

/** Higgsfield's first row: big 16:9 loops of the six flagship services, scrolling sideways. */
export function ExploreTopRow(props: { tiles: readonly TopRowTile[] }) {
  let track: HTMLUListElement | undefined;
  const scroll = (direction: 1 | -1) =>
    track?.scrollBy({ left: direction * 520, behavior: 'smooth' });
  return (
    <section
      aria-label={t('explore.featuredVideos')}
      class="group/row relative"
      data-testid="explore-top-row"
    >
      <ul
        ref={track}
        class="scrollbar-none flex snap-x snap-mandatory gap-4 overflow-x-auto"
      >
        <For each={props.tiles}>
          {(tile) => (
            <li class="w-[min(512px,82%)] shrink-0 snap-start">
              <LiveLink
                href={tile.href}
                class="group flex flex-col gap-2"
                testId="explore-top-card"
              >
                <div class="aspect-video overflow-hidden rounded-lg bg-skeleton">
                  <LoopVideo
                    src={tile.media.src}
                    poster={tile.media.poster}
                    class="transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                </div>
                <div class="flex flex-col">
                  <span class="font-bold text-base text-ink uppercase">
                    {topRowLabel(tile)}
                  </span>
                  <span class="truncate text-ink-muted text-sm">
                    {tile.client}
                  </span>
                </div>
              </LiveLink>
            </li>
          )}
        </For>
      </ul>
      <div class="pointer-events-none absolute inset-x-2 top-1/3 hidden -translate-y-1/2 justify-between @3xl:flex">
        <Button
          variant="secondary"
          size="icon-md"
          class="pointer-events-auto opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100"
          aria-label={t('explore.scrollRowBack')}
          onClick={() => scroll(-1)}
        >
          <CaretLeftIcon class="size-4" />
        </Button>
        <Button
          variant="secondary"
          size="icon-md"
          class="pointer-events-auto opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100"
          aria-label={t('explore.scrollRowForward')}
          onClick={() => scroll(1)}
        >
          <CaretRightIcon class="size-4" />
        </Button>
      </div>
    </section>
  );
}

const serviceName = (tile: ServiceTile) => t(`explore.services_${tile.key}`);
const serviceBody = (tile: ServiceTile) =>
  t(`explore.services_${tile.key}Body`);

/** The Studio promo and six service tiles, each a loop of Eric's work in that service. */
export function ExploreServices(props: {
  tiles: readonly ServiceTile[];
  studioHref: string;
}) {
  return (
    <section
      aria-label={t('explore.services_label')}
      class="grid grid-cols-1 gap-4 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
      data-testid="explore-services"
    >
      <div class="flex min-h-48 flex-col justify-between gap-6 rounded-2xl border border-edge-muted bg-surface p-6">
        <div class="flex flex-col gap-2">
          <h2 class="font-bold text-2xl text-ink uppercase leading-tight">
            {t('explore.services_promoTitle')}
          </h2>
          <p class="text-ink-muted">{t('explore.services_promoBody')}</p>
        </div>
        <Button
          as={LiveLink}
          href={props.studioHref}
          variant="accent"
          size="md"
          class="self-start"
        >
          {t('explore.services_promoAction')}
          <ArrowUpRightIcon class="size-4" />
        </Button>
      </div>
      <ul class="grid grid-cols-2 gap-3 @3xl:grid-cols-3">
        <For each={props.tiles}>
          {(tile) => (
            <li>
              <LiveLink
                href={tile.href}
                class="group relative block aspect-[16/10] overflow-hidden rounded-xl bg-skeleton"
                testId="explore-service-card"
              >
                <LoopVideo src={tile.media.src} poster={tile.media.poster} />
                <div class="absolute inset-0 flex flex-col justify-end gap-1 bg-linear-to-t from-page/90 via-page/30 to-transparent p-3">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-bold text-base text-ink">
                      {serviceName(tile)}
                    </span>
                    <span class="rounded-sm bg-accent px-1.5 py-0.5 font-bold text-page text-xxs uppercase">
                      {tile.priceCents
                        ? t('explore.fromPrice', {
                            price: formatUsd(tile.priceCents),
                          })
                        : t('explore.newBadge')}
                    </span>
                  </div>
                  <p class="line-clamp-2 text-ink-muted text-xs @3xl:text-sm">
                    {serviceBody(tile)}
                  </p>
                </div>
              </LiveLink>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

const askTitle = (key: AskKey) => t(`explore.ask_${key}`);

/** The live page's assistant band, answered by V2's own Q. */
export function ExploreAskBand(props: { connectHref: string }) {
  return (
    <section
      class="flex flex-col gap-5 rounded-2xl border border-edge-muted bg-surface p-5 @3xl:p-6"
      data-testid="explore-ask-band"
    >
      <div class="flex flex-col gap-1">
        <span class="font-bold text-accent text-xs uppercase tracking-widest">
          {t('explore.ask_eyebrow')}
        </span>
        <h2 class="font-bold text-ink text-xl">{t('explore.ask_title')}</h2>
        <p class="text-ink-muted text-sm">{t('explore.ask_body')}</p>
      </div>
      <ul class="grid grid-cols-1 gap-2 @xl:grid-cols-2 @5xl:grid-cols-4">
        <For each={ASK_PROMPTS}>
          {(prompt) => (
            <li class="h-full">
              <Button
                as={LiveLink}
                href={props.connectHref}
                variant="outline"
                size="sheet"
                fullWidth
                class="h-full flex-col items-start justify-between gap-3 text-left"
                testId="explore-ask-prompt"
              >
                <span class="font-semibold text-ink">
                  {askTitle(prompt.key)}
                </span>
                <span class="flex flex-wrap gap-1">
                  <For each={prompt.tags}>
                    {(tag) => (
                      <span class="rounded-full bg-ink/5 px-2 py-0.5 text-ink-muted text-xxs">
                        {t(`explore.ask_tags_${tag}`)}
                      </span>
                    )}
                  </For>
                </span>
              </Button>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

/** A portfolio group: tall work five across, or wide work four across. */
export function ExplorePortfolio(props: {
  group: 'shorts' | 'content';
  title: string;
  body: string;
  viewAllHref: string;
  tiles: readonly PortfolioTile[];
}) {
  const tall = () => props.group === 'shorts';
  return (
    <section
      class="flex flex-col gap-4"
      data-testid={`explore-portfolio-${props.group}`}
    >
      <SectionHeading
        title={props.title}
        body={props.body}
        viewAllHref={props.viewAllHref}
      />
      <ul
        class={cn(
          'grid gap-3',
          tall()
            ? 'grid-cols-2 @xl:grid-cols-3 @3xl:grid-cols-4 @5xl:grid-cols-5'
            : 'grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4'
        )}
      >
        <For each={props.tiles}>
          {(tile) => (
            <li>
              <LiveLink
                href={tile.href}
                class={cn(
                  'group relative block overflow-hidden rounded-lg bg-skeleton',
                  tall() ? 'aspect-[9/16]' : 'aspect-video'
                )}
                testId="explore-portfolio-tile"
              >
                <LoopVideo src={tile.media.src} poster={tile.media.poster} />
                <div class="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-linear-to-t from-page/85 to-transparent p-2.5 pt-8">
                  <div class="flex min-w-0 flex-col">
                    <span class="truncate font-semibold text-ink text-sm">
                      {tile.title}
                    </span>
                    <Show when={tile.client}>
                      <span class="truncate text-ink-muted text-xs">
                        {tile.client}
                      </span>
                    </Show>
                  </div>
                </div>
              </LiveLink>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

/** A full-width call to action: talent signup, reviews, custom work. */
export function ExploreBand(props: {
  eyebrow: string;
  title?: string;
  body: string;
  action: JSXElement;
  testId: string;
  icon?: JSXElement;
}) {
  return (
    <section
      class="flex flex-col items-start justify-between gap-4 rounded-2xl border border-edge-muted bg-surface p-5 @3xl:flex-row @3xl:items-center @3xl:p-6"
      data-testid={props.testId}
    >
      <div class="flex flex-col gap-1">
        <span class="flex items-center gap-1.5 font-bold text-accent text-xs uppercase tracking-widest">
          {props.icon}
          {props.eyebrow}
        </span>
        <Show when={props.title}>
          <h2 class="font-bold text-ink text-xl">{props.title}</h2>
        </Show>
        <p class="max-w-2xl text-ink-muted text-sm">{props.body}</p>
      </div>
      {props.action}
    </section>
  );
}

/** A live page as a band's action. */
export function ExploreLiveAction(props: {
  href: string;
  label: string;
  testId?: string;
}) {
  return (
    <Button
      as={LiveLink}
      href={props.href}
      testId={props.testId}
      variant="primary"
      size="md"
      class="shrink-0"
    >
      {props.label}
      <ArrowUpRightIcon class="size-4" />
    </Button>
  );
}

const offerName = (poster: OfferPoster) => t(`explore.offers_${poster.key}`);

/** "Quewd offers": the twelve service posters, each opening its live gig. */
export function ExploreOffers(props: {
  posters: readonly OfferPoster[];
  viewAllHref: string;
}) {
  return (
    <section class="flex flex-col gap-4" data-testid="explore-offers">
      <SectionHeading
        title={t('explore.offers_title')}
        body={t('explore.offers_body')}
        viewAllHref={props.viewAllHref}
      />
      <ul class="grid grid-cols-1 gap-4 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4">
        <For each={props.posters}>
          {(poster) => (
            <li>
              <LiveLink
                href={poster.href}
                class="group flex flex-col gap-2"
                label={offerName(poster)}
                testId="explore-offer-poster"
              >
                <div class="relative aspect-video overflow-hidden rounded-lg bg-skeleton">
                  <img
                    src={poster.art}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    class="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <span class="absolute top-2 right-2 rounded-full bg-page/70 px-2.5 py-1 font-medium text-ink text-xs opacity-0 transition-opacity group-hover:opacity-100 touch:opacity-100">
                    {t('explore.offers_viewGig')}
                  </span>
                </div>
                <div class="flex items-center gap-2">
                  <img
                    src={poster.avatar}
                    alt=""
                    loading="lazy"
                    class="size-6 shrink-0 rounded-full bg-skeleton object-cover"
                  />
                  <div class="flex min-w-0 flex-col">
                    <span class="truncate font-semibold text-ink text-sm">
                      {offerName(poster)}
                    </span>
                    <span class="truncate text-ink-muted text-xs">
                      {t('explore.offers_starring', { name: poster.star })}
                    </span>
                  </div>
                  <div class="ml-auto flex shrink-0 flex-col items-end">
                    <Show when={poster.priceCents}>
                      {(cents) => (
                        <span class="font-semibold text-ink text-sm">
                          {t('explore.fromPrice', {
                            price: formatUsd(cents()),
                          })}
                        </span>
                      )}
                    </Show>
                    <Show when={poster.words}>
                      {(count) => (
                        <span class="text-ink-muted text-xs">
                          {t('explore.offers_words', { count: count() })}
                        </span>
                      )}
                    </Show>
                  </div>
                </div>
              </LiveLink>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
