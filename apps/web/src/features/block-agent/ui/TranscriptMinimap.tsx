/**
 * A thin column of even dashes down the chat's left edge, one per message.
 * They swell like an audio wave around the pointer, or around the messages on
 * screen (Quewd blue) while nothing is hovered. Hover names the message;
 * click scrolls to it.
 * Phones skip it: its dashes cannot be tapped, and the thumb scrolls.
 */
import { Tooltip } from '@ui';
import { cn } from '@ui/utils/classname';
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { dashWidths, type MinimapMark } from '../core/transcript-minimap';

export function TranscriptMinimap(props: {
  marks: readonly MinimapMark[];
  onJump: (id: string) => void;
}) {
  const [hovered, setHovered] = createSignal<number>();
  const widths = createMemo(() => dashWidths(props.marks, hovered()));
  let column: HTMLElement | undefined;

  // A long chat has more dashes than fit: keep the current one in the column.
  createEffect(() => {
    const current = props.marks.findLastIndex((mark) => mark.active);
    const dash = column?.querySelectorAll<HTMLElement>('[data-minimap-dash]')[
      current
    ];
    if (!column || !dash || hovered() !== undefined) return;
    column.scrollTop =
      dash.offsetTop - (column.clientHeight - dash.offsetHeight) / 2;
  });

  return (
    <Show when={props.marks.length > 1}>
      <nav
        ref={(element) => {
          column = element;
        }}
        aria-label="Messages"
        data-transcript-minimap
        class="pointer-events-none absolute top-1/2 touch:hidden left-1 z-10 flex max-h-[70%] -translate-y-1/2 flex-col overflow-hidden"
        onPointerLeave={() => setHovered(undefined)}
      >
        <For each={props.marks}>
          {(mark, index) => (
            <Tooltip label={mark.label || 'Message'} placement="right">
              <button
                type="button"
                data-minimap-dash
                data-kind={mark.kind}
                data-active={mark.active ? 'true' : undefined}
                aria-label={mark.label || 'Message'}
                aria-current={mark.active ? 'location' : undefined}
                class="pointer-events-auto flex h-2.5 w-7 shrink-0 items-center rounded-xs outline-none focus-visible:ring-1 focus-visible:ring-accent"
                onPointerEnter={() => setHovered(index())}
                onClick={() => props.onJump(mark.id)}
              >
                <span
                  class={cn(
                    'h-0.5 rounded-full transition-[width,background-color] duration-150 ease-out motion-reduce:transition-none',
                    mark.active
                      ? 'bg-accent'
                      : hovered() === index()
                        ? 'bg-ink/70'
                        : 'bg-ink/30'
                  )}
                  style={{ width: `${widths()[index()]}px` }}
                />
              </button>
            </Tooltip>
          )}
        </For>
      </nav>
    </Show>
  );
}
