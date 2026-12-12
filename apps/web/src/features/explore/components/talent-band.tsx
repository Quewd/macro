import { t } from '@app/lib/i18n';
import { HomeAction, homeAsset } from './explore-sections';
import styles from './talent-band.module.css';

const PHONE = '(max-width: 639px)';

/** Talent signup: the paint-splatter artwork full bleed, the glass lockup and the metal headline. */
export function ExploreTalentBand(props: { href: string }) {
  return (
    <section
      class={styles.hero}
      aria-labelledby="explore-talent-title"
      data-testid="explore-talent-band"
    >
      <picture class={styles.art}>
        <source
          media={PHONE}
          type="image/avif"
          srcset={homeAsset('talent-splatter-phone.avif')}
        />
        <source
          media={PHONE}
          type="image/webp"
          srcset={homeAsset('talent-splatter-phone.webp')}
        />
        <source
          type="image/avif"
          srcset={homeAsset('talent-splatter-wide.avif')}
        />
        <img
          src={homeAsset('talent-splatter-wide.webp')}
          alt=""
          loading="lazy"
          decoding="async"
        />
      </picture>
      <span class={styles.scrim} aria-hidden="true" />
      <div class={styles.content}>
        <img
          class={styles.glassLogo}
          src={homeAsset('talent-quewd-glass-blue.webp')}
          alt="Quewd"
          loading="lazy"
          decoding="async"
        />
        <h2 id="explore-talent-title" class={styles.headline}>
          {t('explore.talent_eyebrow')}
        </h2>
        <p class={styles.body}>{t('explore.talent_body')}</p>
        <div class={styles.action}>
          <HomeAction
            href={props.href}
            label={t('explore.talent_action')}
            testId="explore-talent-apply"
          />
        </div>
      </div>
    </section>
  );
}
