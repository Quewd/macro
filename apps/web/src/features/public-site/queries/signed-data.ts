import { type MediaTokens, signMedia } from '../core/media-tokens';
import {
  loadFallbackTokens,
  loadPublicCatalog,
  loadPublicPortfolio,
} from '../data/public-data';
import {
  readMediaTokens,
  storedMediaTokens,
  storeMediaTokens,
  takeEarlyMediaTokens,
} from './media-tokens';

let tokensInFlight: Promise<MediaTokens> | undefined;

/**
 * V2's fresh signatures, else (service not 200, network off) the ones the
 * bundle shipped with. A recent answer kept on this device is used at once,
 * so a visit after the first waits for no network before its pictures start;
 * one request at a time asks for it.
 */
function mediaTokens(): Promise<MediaTokens> {
  const kept = storedMediaTokens();
  if (kept) return Promise.resolve(kept);
  tokensInFlight ??= (async () => {
    try {
      const early = await takeEarlyMediaTokens();
      if (early) {
        storeMediaTokens(early);
        return early;
      }
      const tokens = await readMediaTokens();
      if (tokens.isOk()) {
        storeMediaTokens(tokens.value);
        return tokens.value;
      }
      return await loadFallbackTokens();
    } finally {
      tokensInFlight = undefined;
    }
  })();
  return tokensInFlight;
}

/** The portfolio with playable (signed) media addresses. */
export async function loadSignedPortfolio() {
  const [portfolio, tokens] = await Promise.all([
    loadPublicPortfolio(),
    mediaTokens(),
  ]);
  return signMedia(portfolio, tokens);
}

let explore: ReturnType<typeof readSignedExplore> | undefined;

async function readSignedExplore() {
  const [portfolio, catalog, tokens] = await Promise.all([
    loadPublicPortfolio(),
    loadPublicCatalog(),
    mediaTokens(),
  ]);
  return { portfolio: signMedia(portfolio, tokens), catalog };
}

/**
 * Explore's data: the signed portfolio and the catalog. One read at a time, and
 * a started one is shared, so the app can fetch it while idle and Explore
 * opens with it already in hand.
 */
export function loadSignedExplore() {
  explore ??= readSignedExplore().catch((error: unknown) => {
    explore = undefined;
    throw error;
  });
  return explore;
}

/** Drops the shared read, so the next one asks again (a pull-to-refresh). */
export function forgetSignedExplore() {
  explore = undefined;
}
