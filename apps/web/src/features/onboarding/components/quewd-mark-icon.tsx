import QuewdMark from '@icon/quewd-logo.svg';
import type { JSX } from 'solid-js';

// The Quewd swirl. The component names are kept: sign-in, invite and
// onboarding screens import them.
export function QuewdMarkIcon(props: {
  style?: JSX.CSSProperties;
  class?: string;
}) {
  return (
    <QuewdMark aria-hidden="true" class={props.class} style={props.style} />
  );
}

/** The Quewd badge: the white swirl on the blue glass tile, heading sign-in and invite cards. */
export function QuewdMarkTile() {
  return (
    <div
      aria-hidden="true"
      class="flex size-16 items-center justify-center rounded-[18px] text-on-accent"
      style={{
        background: 'var(--quewd-glass-blue-face)',
        'box-shadow': 'var(--quewd-glass-blue-shadow)',
      }}
    >
      <QuewdMarkIcon class="size-9" />
    </div>
  );
}
