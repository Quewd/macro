const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * The scroll behavior for scripted scrolls: 'smooth', or 'auto' when the
 * person asked the OS to reduce motion (WCAG 2.3.3). Read at call time so a
 * settings change applies without a reload.
 */
export function smoothScroll(): ScrollBehavior {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return 'smooth';
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches ? 'auto' : 'smooth';
}
