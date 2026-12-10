/**
 * A thin column of dashes down the chat's left edge, one per message: a
 * prompt's dash is longer and brighter than a reply's, the messages on
 * screen are Quewd blue. Hover names the message; click scrolls to it.
 * Phones skip it: its 6px dashes cannot be tapped, and the thumb scrolls.
 */
import { Tooltip } from '@ui';
import { cn } from '@ui/utils/classname';
import { For, Show } from 'solid-js';
import type { MinimapMark } from '../core/transcript-minimap';

export function TranscriptMinimap(props: {
  marks: readonly MinimapMark[];
  onJump: (id: string) => void;
}) {
  return (
    <Show when={props.marks.length > 1}>
      <nav
        aria-label="Messages"
        data-transcript-minimap
        class="pointer-events-none absolute top-1/2 touch:hidden left-1 z-10 flex max-h-[70%] -translate-y-1/2 flex-col overflow-hidden"
      >
        <For each={props.marks}>
          {(mark) => (
            <Tooltip label={mark.label || 'Message'} placement="right">
              <button
                type="button"
                data-minimap-dash
                data-kind={mark.kind}
                data-active={mark.active ? 'true' : undefined}
                aria-label={mark.label || 'Message'}
                aria-current={mark.active ? 'location' : undefined}
                class="pointer-events-auto flex h-1.5 w-5 shrink-0 items-center rounded-xs outline-none focus-visible:ring-1 focus-visible:ring-accent"
                onClick={() => props.onJump(mark.id)}
              >
                <span
                  class={cn(
                    'h-0.5 rounded-full transition-colors',
                    mark.kind === 'user' ? 'w-3' : 'w-2',
                    mark.active
                      ? 'bg-accent'
                      : mark.kind === 'user'
                        ? 'bg-ink/45 hover:bg-ink/70'
                        : 'bg-ink/20 hover:bg-ink/50'
                  )}
                />
              </button>
            </Tooltip>
          )}
        </For>
      </nav>
    </Show>
  );
}
