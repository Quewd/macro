import { t } from '@app/lib/i18n';
import { dismissBootShell } from '@components/app/boot-shell';
import {
  QuewdSwirlIcon,
  QuewdWordmark,
} from '@components/app/sidebar-next/quewd-icons';
import { A, useNavigate } from '@solidjs/router';
import { buttonClasses } from '@ui';
import { onMount } from 'solid-js';
import { parkExploreReturn } from '../core/explore-access';
import { ExploreAccessProvider } from '../explore-access-context';
import { ExploreView } from './explore-home';

/** Sign up, then back to Explore: the auth page honors `next`, onboarding too. */
const SIGNUP_THEN_EXPLORE = `/signup?next=${encodeURIComponent('/explore')}`;

/**
 * quewd.com's front door for a signed-out visitor: Explore full width, no
 * app chrome, with the Quewd logo on the left and Log in and Sign up on the
 * right, as on the live quewd.com header.
 */
export function PublicExplorePage() {
  const navigate = useNavigate();
  // The root renders no route shell, so this page takes over from index.html's.
  onMount(dismissBootShell);
  const requireAccount = (href: string) => {
    parkExploreReturn(href);
    navigate(SIGNUP_THEN_EXPLORE);
  };
  return (
    <div
      class="flex h-dvh flex-col bg-panel"
      data-testid="public-explore"
      data-ui="public-explore"
    >
      {/* Same height as the app's top bar, so Explore starts where it does
          signed in. */}
      <header class="flex h-12 shrink-0 items-center justify-between gap-3 px-4 touch:px-(--mobile-chrome-gutter)">
        <A
          href="/"
          aria-label={t('explore.public_home')}
          class="flex items-center gap-2"
          data-testid="public-home"
        >
          <QuewdSwirlIcon class="size-5 shrink-0 text-accent" />
          <QuewdWordmark word="quewd" class="text-xl" />
        </A>
        <nav class="flex items-center gap-2">
          <A
            href="/login"
            class={buttonClasses({ variant: 'secondary', size: 'md' })}
            data-testid="public-log-in"
          >
            {t('explore.public_logIn')}
          </A>
          <A
            href="/signup"
            class={buttonClasses({
              variant: 'accent',
              size: 'md',
              finish: 'brand',
            })}
            data-testid="public-sign-up"
          >
            {t('explore.public_signUp')}
          </A>
        </nav>
      </header>
      <div class="min-h-0 flex-1">
        <ExploreAccessProvider value={{ requireAccount }}>
          <ExploreView />
        </ExploreAccessProvider>
      </div>
    </div>
  );
}
