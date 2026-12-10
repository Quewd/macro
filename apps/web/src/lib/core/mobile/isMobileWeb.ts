import { isMobile } from './isMobile';
import { isNativeMobilePlatform } from './isNativeMobilePlatform';

/**
 * A phone in a browser, not the iOS or Android app. The phone website keeps
 * every destination in the menu its top bar opens and has no bottom dock; the
 * apps keep their dock.
 */
export function isMobileWeb(): boolean {
  return isMobile() && !isNativeMobilePlatform();
}
