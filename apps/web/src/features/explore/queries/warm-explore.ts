import { findItem } from '@app/features/public-site/core/public-pages-model';
import { loadSignedExplore } from '@app/features/public-site/queries/signed-data';
import { posterOf } from '../core/explore-model';
import { HERO_CATEGORIES, stageClips } from '../core/hero-catalog';

/** The stage cards on screen when Explore opens: the front one and three each side. */
const OPENING_CARDS = 7;

/**
 * Explore's data (catalog, portfolio, signed addresses), then the posters of
 * the cards the page opens on, so the browser has them when Explore is clicked.
 * Run while the app is idle; nothing here is needed for anything else.
 */
export async function warmExplore(): Promise<void> {
  const { portfolio } = await loadSignedExplore();
  if (typeof Image === 'undefined') return;
  for (const clip of stageClips(HERO_CATEGORIES, 0).slice(0, OPENING_CARDS)) {
    if (!('slug' in clip)) continue;
    const item = findItem(portfolio, clip.slug);
    const poster = item && posterOf(item);
    if (poster) new Image().src = poster;
  }
}
