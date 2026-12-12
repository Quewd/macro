import { QuewdBackdrop } from '@app/features/agents-view/components/quewd-backdrop/QuewdBackdrop';
import { PublicSiteHeader } from '@app/features/public-site/public-site-header';
import { dismissBootShell } from '@components/app/boot-shell';
import { useNavigate } from '@solidjs/router';
import { onMount } from 'solid-js';
import { parkExploreReturn } from '../core/explore-access';
import { ExploreAccessProvider } from '../explore-access-context';
import { ExploreView } from './explore-home';

/** Sign up, then back to Explore: the auth page honors `next`, onboarding too. */
const SIGNUP_THEN_EXPLORE = `/signup?next=${encodeURIComponent('/explore')}`;

/**
 * quewd.com's front door for a signed-out visitor: Explore full width, no app
 * chrome, under the public site header (Eric's design: the Quewd badge left;
 * Search, Log in and Sign up right).
 */
export function PublicExplorePage() {
  const navigate = useNavigate();
  // The root renders no route shell, so this page takes over from index.html's.
  onMount(dismissBootShell);
  const requireAccount = (itemKey: string) => {
    parkExploreReturn(itemKey);
    navigate(SIGNUP_THEN_EXPLORE);
  };
  const focusPrompt = () =>
    document
      .querySelector<HTMLTextAreaElement>('[data-testid="explore-hero-prompt"]')
      ?.focus();
  return (
    <div
      class="relative isolate h-dvh"
      data-testid="public-explore"
      data-ui="public-explore"
    >
      {/* Eric's cell field behind the whole page, as in his design. */}
      <div class="pointer-events-none fixed inset-0 -z-10">
        <QuewdBackdrop cover="parent" />
      </div>
      <PublicSiteHeader onSearch={focusPrompt} />
      <ExploreAccessProvider value={{ requireAccount }}>
        <ExploreView />
      </ExploreAccessProvider>
    </div>
  );
}
