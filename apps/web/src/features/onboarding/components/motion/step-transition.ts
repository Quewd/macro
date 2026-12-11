/** Small compositor-only handoff, with no motion for reduced-motion users. */
export function animateOnboardingStep(
  element: HTMLElement,
  direction: 'in' | 'out'
) {
  if (
    typeof element.animate !== 'function' ||
    typeof window.matchMedia !== 'function' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;

  return element.animate(
    direction === 'in'
      ? [
          { opacity: 0, transform: 'translateY(6px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ]
      : [
          { opacity: 1, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(-6px)' },
        ],
    {
      duration: direction === 'in' ? 260 : 160,
      easing: 'cubic-bezier(.22,1,.36,1)',
      fill: direction === 'in' ? 'none' : 'forwards',
    }
  );
}

/**
 * Longest a handoff may hold the page inert. The fade takes 160 ms; a paused
 * or throttled timeline can withhold `finish` for good, and an inert page
 * ignores every later click, so the swap happens by then regardless.
 */
export const STEP_HANDOFF_LIMIT_MS = 1_000;

/** Fade between account decisions without accepting duplicate actions mid-handoff. */
export function transitionOnboardingStep(
  element: HTMLElement,
  commit: () => void
) {
  let settled = false;
  let animation = animateOnboardingStep(element, 'out');
  const finish = () => {
    if (settled) return;
    settled = true;
    clearTimeout(limit);
    animation?.cancel();
    commit();
    animation = animateOnboardingStep(element, 'in');
    element.inert = false;
  };
  element.inert = true;
  const limit = setTimeout(finish, STEP_HANDOFF_LIMIT_MS);
  if (animation) {
    animation.onfinish = finish;
    // Cancelled by anything but this handoff (its own cancel runs after
    // `settled` is set): still swap, or the page stays inert.
    animation.oncancel = finish;
  } else finish();
  return () => {
    settled = true;
    clearTimeout(limit);
    animation?.cancel();
    element.inert = false;
  };
}
