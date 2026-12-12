import { type MediaTokens, signMedia } from '../core/media-tokens';
import { loadPublicCatalog, loadPublicPortfolio } from '../data/public-data';
import { readMediaTokens } from './media-tokens';

const NO_TOKENS: MediaTokens = { expires: 0, tokens: {} };

/**
 * The portfolio with playable (signed) media addresses. Without tokens the
 * pages still render: every media address is null, so tiles show their
 * placeholder and the viewer says the video can't play.
 */
export async function loadSignedPortfolio() {
  const [portfolio, tokens] = await Promise.all([
    loadPublicPortfolio(),
    readMediaTokens(),
  ]);
  return signMedia(portfolio, tokens.isOk() ? tokens.value : NO_TOKENS);
}

/**
 * Explore's data: the signed portfolio and the catalog. Explore is all
 * video, so without signatures it fails (its query retries) instead of
 * showing an empty page.
 */
export async function loadSignedExplore() {
  const [portfolio, catalog, tokens] = await Promise.all([
    loadPublicPortfolio(),
    loadPublicCatalog(),
    readMediaTokens(),
  ]);
  if (tokens.isErr())
    throw new Error(
      `media signatures: ${tokens.error.map((error) => error.code).join(', ')}`
    );
  return { portfolio: signMedia(portfolio, tokens.value), catalog };
}
