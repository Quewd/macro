import { cn } from '@ui';
import { type JSX, Show } from 'solid-js';

/**
 * A company's real logo on Quewd's gloss tile: a white, lit rounded square
 * (light in both themes so dark and colored marks both read), a glass
 * highlight over the top half, an inner rim and a soft drop shadow. When a
 * company has no logo, the tile shows a clean monogram instead of a generic
 * icon.
 */
export function LogoTile(props: {
  /** The logo (an svg or img); a monogram of `name` when absent. */
  children?: JSX.Element;
  name: string;
  /** 36px in lists, 28px in tight places. */
  size?: 'md' | 'sm';
  /** Soften the tile when the integration is paused. */
  muted?: boolean;
  class?: string;
}) {
  const small = () => props.size === 'sm';
  return (
    <span
      aria-hidden="true"
      data-logo-tile
      class={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden text-[rgb(11_26_46)]',
        'bg-[linear-gradient(180deg,white,rgb(236_240_246))]',
        'shadow-[inset_0_1px_0_rgb(255_255_255),inset_0_-1px_1px_rgb(15_40_80/0.14),0_0_0_1px_rgb(15_40_80/0.11),0_1px_2px_rgb(15_40_80/0.2)]',
        small()
          ? 'size-7 rounded-[8px] [&_img]:size-4 [&_svg]:size-4'
          : 'size-9 rounded-[10px] [&_img]:size-5 [&_svg]:size-5',
        props.muted && 'opacity-60',
        props.class
      )}
    >
      <span class="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-[linear-gradient(180deg,rgb(255_255_255/0.95),rgb(255_255_255/0.15))]" />
      <span class="relative flex items-center justify-center">
        <Show
          when={props.children}
          fallback={
            <span
              class={cn(
                'font-semibold leading-none text-accent',
                small() ? 'text-[13px]' : 'text-[16px]'
              )}
            >
              {monogram(props.name)}
            </span>
          }
        >
          {props.children}
        </Show>
      </span>
    </span>
  );
}

/** The first letter of the first word that has one. */
export function monogram(name: string): string {
  const letter = name.match(/[\p{L}\p{N}]/u)?.[0];
  return (letter ?? '?').toUpperCase();
}
