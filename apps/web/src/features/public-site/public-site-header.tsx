import { heroAsset } from '@app/features/explore/components/explore-hero';
import { t } from '@app/lib/i18n';
import QuewdSearchGlyph from '@icon/system/regular/magnifying-glass.svg';
import { A } from '@solidjs/router';
import { Button, buttonClasses } from '@ui';
import { createSignal, onCleanup, onMount } from 'solid-js';
import '@app/features/explore/explore.css';

/** Past this much scroll the header tightens (Eric's design: `.nav.mini`). */
const MINI_AFTER_PX = 40;

/**
 * The public site's header (Eric's design, artifact "Quewd · desktop
 * explore"): fixed over the page, the Quewd glass badge on the left; Search,
 * Log in and Sign up keys on the right. It tightens once the page scrolls.
 * Every public page (Explore, legal, profiles) wears this one header.
 */
export function PublicSiteHeader(props: { onSearch?: () => void }) {
  const [mini, setMini] = createSignal(false);
  onMount(() => {
    const onScroll = (e: Event) => {
      const el = e.target;
      const top = el instanceof Element ? el.scrollTop : (window.scrollY ?? 0);
      setMini(top > MINI_AFTER_PX);
    };
    window.addEventListener('scroll', onScroll, {
      capture: true,
      passive: true,
    });
    onCleanup(() =>
      window.removeEventListener('scroll', onScroll, { capture: true })
    );
  });
  return (
    <header
      class="site-nav"
      data-mini={mini() || undefined}
      data-testid="public-site-header"
    >
      <A
        href="/"
        class="site-brand"
        aria-label={t('explore.public_home')}
        data-testid="public-home"
      >
        <img src={heroAsset('quewd-badge.webp')} alt="" />
      </A>
      <nav class="site-actions">
        <Button
          variant="accent"
          finish="key"
          keySize="round"
          aria-label={t('explore.public_search')}
          onClick={() => props.onSearch?.()}
          data-testid="public-search"
        >
          <QuewdSearchGlyph />
        </Button>
        <A
          href="/login"
          class={buttonClasses({ variant: 'accent', finish: 'key' })}
          data-testid="public-log-in"
        >
          {t('explore.public_logIn')}
        </A>
        <A
          href="/signup"
          class={buttonClasses({ variant: 'accent', finish: 'key-brand' })}
          data-testid="public-sign-up"
        >
          {t('explore.public_signUp')}
        </A>
      </nav>
    </header>
  );
}
