import { dismissBootShell } from '@components/app/boot-shell';
import { onMount, type ParentProps } from 'solid-js';
import { PublicSiteFooter } from './public-site-footer';
import { PublicSiteHeader } from './public-site-header';

/**
 * A public quewd.com page in V2: the site's top bar, the page, the footer.
 * No app chrome, readable signed in or out, at any width.
 */
export function PublicSitePage(props: ParentProps<{ testId: string }>) {
  onMount(dismissBootShell);
  return (
    <div
      class="flex h-dvh flex-col bg-panel text-ink"
      data-testid={props.testId}
      data-ui="public-site"
    >
      <PublicSiteHeader />
      {/* The header floats over the page (fixed); the page starts below it. */}
      <div class="@container min-h-0 flex-1 overflow-y-auto pt-[68px]">
        {props.children}
        <PublicSiteFooter />
      </div>
    </div>
  );
}
