import { PublicSiteFooter } from '@app/features/public-site/public-site-footer';
import { t } from '@app/lib/i18n';
import { A } from '@solidjs/router';
import { Show } from 'solid-js';
import { useExploreAccess } from '../explore-access-context';

/**
 * What Quewd is and why it asks for Google data, for a signed-out visitor.
 * Google's review of the app reads this on the home page.
 */
export function ExploreAbout() {
  const access = useExploreAccess();
  return (
    <Show when={access.requireAccount}>
      <section
        class="mx-auto grid w-full max-w-[1600px] gap-8 px-4 py-12 text-ink-muted text-sm leading-6 touch:px-(--mobile-chrome-gutter) @3xl:grid-cols-2 @3xl:px-6"
        aria-labelledby="explore-about-title"
        data-testid="explore-about"
      >
        <div>
          <h2
            id="explore-about-title"
            class="mb-2 font-medium text-base text-ink"
          >
            {t('explore.about_title')}
          </h2>
          <p>{t('explore.about_body')}</p>
        </div>
        <div>
          <h3 class="mb-2 font-medium text-base text-ink">
            {t('explore.about_google_title')}
          </h3>
          <p>{t('explore.about_google_body')}</p>
          <A
            href="/privacy"
            class="mt-2 inline-block underline underline-offset-2 hover:text-ink"
          >
            {t('explore.about_google_privacy')}
          </A>
        </div>
      </section>
      <PublicSiteFooter />
    </Show>
  );
}
