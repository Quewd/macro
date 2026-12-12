import { t } from '@app/lib/i18n';
import ApertureIcon from '@phosphor/aperture.svg';
import ArrowUpRightIcon from '@phosphor/arrow-up-right.svg';
import CameraIcon from '@phosphor/camera.svg';
import FilmSlateIcon from '@phosphor/film-slate.svg';
import GiftIcon from '@phosphor/gift.svg';
import GraduationCapIcon from '@phosphor/graduation-cap.svg';
import MegaphoneIcon from '@phosphor/megaphone-simple.svg';
import MicrophoneIcon from '@phosphor/microphone.svg';
import PackageIcon from '@phosphor/package.svg';
import PlantIcon from '@phosphor/plant.svg';
import ScissorsIcon from '@phosphor/scissors.svg';
import UserSoundIcon from '@phosphor/user-sound.svg';
import VideoIcon from '@phosphor/video.svg';
import { For, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import {
  formatUsd,
  type OfferKey,
  type OfferPoster,
} from '../core/explore-model';
import { HomeAction, HomeHeading, LiveLink } from './explore-sections';
import styles from './offer-posters.module.css';

const OFFER_ICONS: Record<OfferKey, typeof CameraIcon> = {
  ugc: CameraIcon,
  ads: MegaphoneIcon,
  spokesperson: UserSoundIcon,
  vsls: VideoIcon,
  'podcast-ads': MicrophoneIcon,
  organic: PlantIcon,
  editing: ScissorsIcon,
  'product-demos': PackageIcon,
  'raw-footage': ApertureIcon,
  unboxing: GiftIcon,
  commercials: FilmSlateIcon,
  courses: GraduationCapIcon,
};

const offerLabel = (poster: OfferPoster) =>
  `${t(`explore.offers_${poster.key}`)} · ${t('explore.offers_starring', { name: poster.star })}`;

/**
 * "Quewd offers": the twelve service posters, each opening its live gig. The
 * price always shows; under a mouse the art zooms inside its card, the edge
 * lights and "View gig" appears.
 */
export function ExploreOffers(props: {
  posters: readonly OfferPoster[];
  viewAllHref: string;
}) {
  return (
    <section
      class={styles.section}
      aria-labelledby="explore-offers-title"
      data-testid="explore-offers"
    >
      <HomeHeading
        id="explore-offers-title"
        title={t('explore.offers_title')}
        body={t('explore.offers_body')}
      />
      <div class={styles.stage}>
        <ul class={styles.grid}>
          <For each={props.posters}>
            {(poster) => <Poster poster={poster} />}
          </For>
        </ul>
        <div class={styles.pillRow}>
          <HomeAction
            href={props.viewAllHref}
            label={t('explore.viewAll')}
            testId="explore-offers-view-all"
            arrow
          />
        </div>
      </div>
    </section>
  );
}

function Poster(props: { poster: OfferPoster }) {
  return (
    <li class={styles.tile}>
      <div class={styles.media}>
        <img
          class={styles.art}
          src={props.poster.art}
          alt=""
          loading="lazy"
          decoding="async"
        />
      </div>
      <span class={styles.sheen} />
      <span class={styles.glow} />
      <span class={styles.shade} />
      <LiveLink
        href={props.poster.href}
        class={styles.trigger}
        label={offerLabel(props.poster)}
        testId="explore-offer-poster"
      >
        <span class="sr-only">{offerLabel(props.poster)}</span>
      </LiveLink>
      <div class={styles.top} aria-hidden="true">
        <span class={styles.gig}>
          {t('explore.offers_viewGig')}
          <ArrowUpRightIcon class={styles.gigIcon} />
        </span>
        <span class={styles.ribbon}>
          <Dynamic
            component={OFFER_ICONS[props.poster.key]}
            class={styles.ribbonIcon}
          />
        </span>
      </div>
      <div class={styles.info} aria-hidden="true">
        <span class={styles.chip}>
          <span class={styles.avatar}>
            <img src={props.poster.avatar} alt="" loading="lazy" />
            <span class={styles.avatarRing} />
          </span>
        </span>
        <Show when={props.poster.priceCents}>
          {(cents) => (
            <span class={styles.price}>
              <span class={styles.priceClip}>
                <span class={styles.priceRow}>
                  <span class={styles.pricePart}>
                    {t('explore.fromPrice', { price: formatUsd(cents()) })}
                  </span>
                  <Show when={props.poster.words}>
                    {(count) => (
                      <span class={styles.pricePart}>
                        {t('explore.offers_words', { count: count() })}
                      </span>
                    )}
                  </Show>
                </span>
              </span>
            </span>
          )}
        </Show>
      </div>
      <span class={styles.border} />
    </li>
  );
}
