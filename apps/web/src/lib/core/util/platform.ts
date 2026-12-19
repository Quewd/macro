import { type as osType } from '@tauri-apps/plugin-os';

type QuewdPlatform = 'web' | 'desktop' | 'ios' | 'android';
type NativeMobilePlatform = Extract<QuewdPlatform, 'ios' | 'android'>;

let cached: QuewdPlatform | undefined;

function detectPlatform(): QuewdPlatform {
  if (!isTauri()) return 'web';
  const os = osType();
  if (os === 'ios') return 'ios';
  if (os === 'android') return 'android';
  return 'desktop';
}

export function getPlatform(): QuewdPlatform {
  if (cached === undefined) cached = detectPlatform();
  return cached;
}

export function isPlatform(target: QuewdPlatform | QuewdPlatform[]): boolean {
  const platform = getPlatform();
  return Array.isArray(target)
    ? target.includes(platform)
    : platform === target;
}

function isMobilePlatform(): boolean;
function isMobilePlatform(
  platform: QuewdPlatform
): platform is NativeMobilePlatform;
function isMobilePlatform(platform: QuewdPlatform = getPlatform()): boolean {
  return platform === 'ios' || platform === 'android';
}

/** Whether this is the desktop (Tauri) app on macOS/Windows/Linux. */
export function isDesktopPlatform(): boolean {
  return isPlatform('desktop');
}

/** Whether this is the desktop (Tauri) app on macOS, which has a Dock. */
export function isMacDesktopPlatform(): boolean {
  return isDesktopPlatform() && osType() === 'macos';
}

/** Whether the macOS desktop app floats its 44px title row over the page. */
export function hasOverlayTitleBar(): boolean {
  if (previewsDesktopChrome()) return true;
  return isPlatform('desktop') && osType() === 'macos';
}

/**
 * Dev only: a browser tab draws the macOS desktop chrome, so layout checks
 * can see it without the app (`localStorage['quewd:preview-desktop-chrome'] = '1'`).
 */
function previewsDesktopChrome(): boolean {
  return (
    import.meta.env.DEV &&
    typeof localStorage !== 'undefined' &&
    localStorage.getItem('quewd:preview-desktop-chrome') === '1'
  );
}

export function getNativeMobilePlatform() {
  const platform = getPlatform();
  return isMobilePlatform(platform) ? platform : undefined;
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}
