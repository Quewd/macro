import { t } from '@app/lib/i18n';
import { A } from '@solidjs/router';
import { For } from 'solid-js';

const LINKS = [
  { href: '/explore', label: 'publicSite.footer_explore' },
  { href: '/terms', label: 'publicSite.footer_terms' },
  { href: '/privacy', label: 'publicSite.footer_privacy' },
  { href: '/support', label: 'publicSite.footer_support' },
  { href: '/delete-account', label: 'publicSite.footer_deleteAccount' },
] as const;

/** The public pages' footer: the legal and help addresses, always reachable. */
export function PublicSiteFooter() {
  return (
    <footer
      class="mx-auto flex w-full max-w-[1600px] flex-col gap-3 border-edge-muted border-t px-4 py-8 text-ink-muted text-sm touch:px-(--mobile-chrome-gutter) @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:px-6"
      data-testid="public-site-footer"
    >
      <nav
        aria-label={t('publicSite.footer_label')}
        class="flex flex-wrap gap-x-5 gap-y-2"
      >
        <For each={LINKS}>
          {(link) => (
            <A href={link.href} class="hover:text-ink">
              {t(link.label)}
            </A>
          )}
        </For>
      </nav>
      <span class="text-ink-extra-muted text-xs">
        {t('publicSite.footer_company')}
      </span>
    </footer>
  );
}
