import { isMobile } from './isMobile';
import { isNativeMobilePlatform } from './isNativeMobilePlatform';

/** What decides the phone website; tests pass their own device. */
export type MobileWebDevice = {
  isMobile: () => boolean;
  isNativeMobilePlatform: () => boolean;
};

const THIS_DEVICE: MobileWebDevice = { isMobile, isNativeMobilePlatform };

/**
 * A phone in a browser, not the iOS or Android app. The phone website keeps
 * every destination in the menu its top bar opens and has no bottom dock; the
 * apps keep their dock.
 */
export function isMobileWeb(device?: MobileWebDevice): boolean {
  if (device) return decide(device);
  // Pinned once per session: a resize or rotation never swaps the shell
  // (menu vs dock) under a page that is already open.
  pinned ??= decide(THIS_DEVICE);
  return pinned;
}

let pinned: boolean | undefined;

function decide(device: MobileWebDevice): boolean {
  return device.isMobile() && !device.isNativeMobilePlatform();
}
