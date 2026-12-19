import { getNativeMobilePlatform } from '@core/util/platform';

/**
 * True inside the iPhone and Android apps that go through the App Store and
 * Google Play. Store rules forbid selling or pointing to a purchase of digital
 * goods that does not use the store's own billing, so every price, trial,
 * upgrade, paywall and checkout is hidden when this is true. Web and desktop
 * are unchanged.
 */
export function isNativeStore(): boolean {
  return getNativeMobilePlatform() !== undefined;
}
