/**
 * A thin column of even dashes down the chat's left edge, one per turn. They
 * swell like an audio wave around the pointer, or around the turn on screen
 * (Quewd blue) while nothing is hovered. Hovering the column opens a floating
 * list of the prompts; clicking a dash or a row, or pressing Enter on it,
 * scrolls there. The column is one tab stop: arrows move between dashes.
 * Phones and narrow panes skip it: its dashes cannot be tapped there, and
 * they would sit on the messages.
 */
import { cn } from '@ui/utils/classname';
import {
  createEffect,
  createMemo,
  createSignal,
  Index,
  on,
  Show,
  untrack,
} from 'solid-js';
import { dashWidths, type MinimapMark } from '../core/transcript-minimap';

/** Fewer turns than this need no map. */
const MIN_MARKS = 3;

export function TranscriptMinimap(props: {
  marks: readonly MinimapMark[];
  onJump: (id: string) => void;
}) {
  const [hovered, setHovered] = createSignal<number>();
  const [focused, setFocused] = createSignal<number>();
  const [open, setOpen] = createSignal(false);
  const current = () => props.marks.findLastIndex((mark) => mark.active);
  // The dash the swell and the list point at: under the pointer, else under
  // the keyboard, else where the reader is.
  const pointed = () => hovered() ?? focused();
  const widths = createMemo(() => dashWidths(props.marks, pointed()));
  let column: HTMLElement | undefined;
  let list: HTMLElement | undefined;

  const dashes = () =>
    column?.querySelectorAll<HTMLElement>('[data-minimap-dash]') ?? [];

  // A long chat has more dashes than fit: keep the current one in the column.
  createEffect(() => {
    const dash = dashes()[current()];
    if (!column || !dash || pointed() !== undefined) return;
    column.scrollTop =
      dash.offsetTop - (column.clientHeight - dash.offsetHeight) / 2;
  });

  // The list opens on the turn the reader is at, then follows the pointer
  // once it moves to another dash.
  // The dash the pointer entered on to open the list is not a move.
  let openedOn: number | undefined;
  let enteringDash = false;
  const rowAt = (index: number) =>
    list?.querySelectorAll<HTMLElement>('[data-minimap-row]')[index];
  const showRow = (index: number, centred: boolean) => {
    const row = rowAt(index);
    if (!list || !row) return;
    if (centred) {
      list.scrollTop =
        row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    } else if (row.offsetTop < list.scrollTop) {
      list.scrollTop = row.offsetTop;
    } else if (
      row.offsetTop + row.offsetHeight >
      list.scrollTop + list.clientHeight
    ) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  };
  createEffect(() => {
    if (!open()) return;
    openedOn = untrack(pointed);
    enteringDash = openedOn === undefined;
    queueMicrotask(() => showRow(untrack(current), true));
  });
  createEffect(
    on(pointed, (index) => {
      if (!open() || index === undefined || index === openedOn) return;
      if (enteringDash) {
        enteringDash = false;
        return;
      }
      openedOn = undefined;
      showRow(index, false);
    })
  );

  const move = (event: KeyboardEvent, index: number) => {
    const last = props.marks.length - 1;
    const next =
      event.key === 'ArrowDown'
        ? Math.min(index + 1, last)
        : event.key === 'ArrowUp'
          ? Math.max(index - 1, 0)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    setFocused(next);
    dashes()[next]?.focus();
  };

  return (
    <Show when={props.marks.length >= MIN_MARKS}>
      <div
        data-transcript-minimap-region
        class="pointer-events-none absolute top-1/2 touch:hidden max-sm:hidden left-1 z-10 flex h-[70%] -translate-y-1/2 items-center"
        onPointerEnter={() => setOpen(true)}
        onPointerLeave={() => {
          setHovered(undefined);
          setOpen(false);
        }}
        onFocusIn={() => setOpen(true)}
        onFocusOut={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null))
            return;
          setFocused(undefined);
          setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
        }}
      >
        <nav
          ref={(element) => {
            column = element;
          }}
          aria-label="Conversation turns"
          data-transcript-minimap
          class="pointer-events-auto flex max-h-full flex-col overflow-hidden"
        >
          <Index each={props.marks}>
            {(mark, index) => (
              <button
                type="button"
                data-minimap-dash
                data-kind={mark().kind}
                data-active={mark().active ? 'true' : undefined}
                aria-label={mark().label || 'Message'}
                aria-current={mark().active ? 'location' : undefined}
                tabIndex={
                  index === (focused() ?? Math.max(current(), 0)) ? 0 : -1
                }
                class="flex h-2.5 w-7 shrink-0 items-center rounded-xs outline-none focus-visible:ring-1 focus-visible:ring-accent"
                onPointerEnter={() => setHovered(index)}
                onFocus={() => setFocused(index)}
                onKeyDown={(event) => move(event, index)}
                onClick={() => props.onJump(mark().id)}
              >
                <span
                  class={cn(
                    'h-0.5 rounded-full transition-[width,background-color] duration-150 ease-out motion-reduce:transition-none',
                    mark().active
                      ? 'bg-accent'
                      : pointed() === index
                        ? 'bg-ink/70'
                        : 'bg-ink/30'
                  )}
                  style={{ width: `${widths()[index]}px` }}
                />
              </button>
            )}
          </Index>
        </nav>
        <Show when={open()}>
          <div
            ref={(element) => {
              list = element;
            }}
            data-minimap-list
            aria-hidden="true"
            class="pointer-events-auto ml-1 max-h-full w-64 overflow-y-auto rounded-lg border border-edge-frame bg-menu p-1 shadow-menu"
          >
            <Index each={props.marks}>
              {(mark, index) => (
                <button
                  type="button"
                  tabIndex={-1}
                  data-minimap-row
                  data-active={mark().active ? 'true' : undefined}
                  class={cn(
                    'block w-full truncate rounded-md px-2 py-1 text-left text-xs outline-none',
                    mark().active
                      ? 'bg-accent/10 text-accent'
                      : pointed() === index
                        ? 'bg-ink/10 text-ink'
                        : 'text-ink-muted hover:bg-ink/10 hover:text-ink'
                  )}
                  onClick={() => props.onJump(mark().id)}
                >
                  {mark().label || 'Message'}
                </button>
              )}
            </Index>
          </div>
        </Show>
      </div>
    </Show>
  );
}
