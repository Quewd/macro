import { QuewdMarkIcon } from '@app/features/onboarding/components/quewd-mark-icon';
import { t } from '@app/lib/i18n';
import { useIsAuthenticated } from '@core/auth';
import { A } from '@solidjs/router';
import { buttonClasses } from '@ui';
import { Show } from 'solid-js';

/**
 * quewd.com's top bar on every public page: the Quewd mark on the left;
 * Log in and blue-glass Sign up on the right (docs/BRAND.md 8b). A signed-in
 * visitor gets one button back into the app instead.
 */
export function PublicSiteHeader() {
  const isAuthenticated = useIsAuthenticated();
  return (
    <header
      class="flex h-16 shrink-0 items-center justify-between gap-3 px-4 touch:px-(--mobile-chrome-gutter)"
      data-ui="public-site-header"
    >
      <A
        href="/"
        aria-label={t('publicSite.home')}
        class="flex size-9 items-center justify-center rounded-[9px] text-[white]"
        style={{
          background: 'var(--quewd-glass-blue-face)',
          'box-shadow': 'var(--quewd-glass-blue-shadow)',
        }}
      >
        <QuewdMarkIcon class="size-5" />
      </A>
      <nav class="flex items-center gap-2">
        <Show
          when={isAuthenticated() === true}
          fallback={
            <>
              <A
                href="/login"
                class={buttonClasses({ variant: 'secondary', size: 'md' })}
                data-testid="public-log-in"
              >
                {t('publicSite.logIn')}
              </A>
              <A
                href="/signup"
                class={buttonClasses({
                  variant: 'accent',
                  size: 'md',
                  class: 'quewd-send-blue',
                })}
                data-testid="public-sign-up"
              >
                {t('publicSite.signUp')}
              </A>
            </>
          }
        >
          <A
            href="/"
            class={buttonClasses({ variant: 'secondary', size: 'md' })}
            data-testid="public-open-app"
          >
            {t('publicSite.openApp')}
          </A>
        </Show>
      </nav>
    </header>
  );
}
