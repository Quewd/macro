import type { JSX } from 'solid-js';
import quewdBadgeUrl from '../../../assets/app-icons/quewd-logo.svg?url';

// The Quewd glass icon badge (swirl), the official favicon artwork. The
// 182x119 viewBox is kept so every call site's sizing still applies.
export function QuewdMarkIcon(props: {
  style?: JSX.CSSProperties;
  class?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 182 119"
      aria-hidden="true"
      class={props.class}
      style={props.style}
    >
      <image
        href={quewdBadgeUrl}
        x="31.5"
        y="0"
        width="119"
        height="119"
        preserveAspectRatio="xMidYMid meet"
      />
    </svg>
  );
}
