import { cn } from '@ui/utils/classname';
import { For } from 'solid-js';

/** The video grid's place while its data loads. */
export function GridSkeleton(props: { tall: boolean }) {
  return (
    <ul
      class={cn(
        'grid gap-3',
        props.tall
          ? 'grid-cols-2 @xl:grid-cols-3 @3xl:grid-cols-4 @5xl:grid-cols-5'
          : 'grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4'
      )}
      aria-hidden="true"
    >
      <For each={Array.from({ length: 10 })}>
        {() => (
          <li
            class={cn(
              'skeleton-shimmer rounded-lg bg-skeleton',
              props.tall ? 'aspect-[9/16]' : 'aspect-video'
            )}
          />
        )}
      </For>
    </ul>
  );
}
