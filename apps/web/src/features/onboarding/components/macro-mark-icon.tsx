import QuewdMark from '@icon/macro-logo.svg';
import type { JSX } from 'solid-js';

// The Quewd swirl. The component names are kept: sign-in, invite and
// onboarding screens import them.
export function MacroMarkIcon(props: {
  style?: JSX.CSSProperties;
  class?: string;
}) {
  return (
    <QuewdMark aria-hidden="true" class={props.class} style={props.style} />
  );
}

/** The Quewd badge: the white swirl on the blue glass tile, heading sign-in and invite cards. */
export function MacroMarkTile() {
  return (
    <div
      aria-hidden="true"
      class="flex size-16 items-center justify-center rounded-[18px] text-white"
      style={{
        background: 'var(--quewd-glass-blue-face)',
        'box-shadow': 'var(--quewd-glass-blue-shadow)',
      }}
    >
      <MacroMarkIcon class="size-9" />
    </div>
  );
}
