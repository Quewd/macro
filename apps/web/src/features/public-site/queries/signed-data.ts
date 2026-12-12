import { type MediaTokens, signMedia } from '../core/media-tokens';
import {
  loadFallbackTokens,
  loadPublicCatalog,
  loadPublicPortfolio,
} from '../data/public-data';
import { readMediaTokens } from './media-tokens';

/**
 * V2's fresh signatures, else (service not 200, network off) the ones the
 * bundle shipped with.
 */
async function mediaTokens(): Promise<MediaTokens> {
  const tokens = await readMediaTokens();
  return tokens.isOk() ? tokens.value : loadFallbackTokens();
}

/** The portfolio with playable (signed) media addresses. */
export async function loadSignedPortfolio() {
  const [portfolio, tokens] = await Promise.all([
    loadPublicPortfolio(),
    mediaTokens(),
  ]);
  return signMedia(portfolio, tokens);
}

/** Explore's data: the signed portfolio and the catalog. */
export async function loadSignedExplore() {
  const [portfolio, catalog, tokens] = await Promise.all([
    loadPublicPortfolio(),
    loadPublicCatalog(),
    mediaTokens(),
  ]);
  return { portfolio: signMedia(portfolio, tokens), catalog };
}
