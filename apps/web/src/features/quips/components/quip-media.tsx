import type { QuipMedia as Media } from '@queries/quips/types';
import { createSignal, For, Match, onCleanup, Show, Switch } from 'solid-js';
import { quipFileUrl } from '../core/media';

/** Pictures in a grid, or one video with controls. A picture opens large. */
export function QuipMedia(props: { media: Media[]; compact?: boolean }) {
  const [open, setOpen] = createSignal<string>();
  const count = () => props.media.length;
  return (
    <Show when={count() > 0}>
      <div
        data-testid="quip-media"
        class={`mt-1 overflow-hidden rounded-xl border border-edge-muted ${
          count() === 1 ? 'max-w-lg' : 'grid grid-cols-2 gap-0.5'
        }`}
      >
        <For each={props.media}>
          {(item, index) => (
            <Switch>
              <Match when={item.kind === 'video'}>
                <video
                  class="max-h-96 w-full bg-scrim"
                  src={quipFileUrl(item.fileId)}
                  controls
                  playsinline
                  preload="metadata"
                  onClick={(event) => event.stopPropagation()}
                />
              </Match>
              <Match when={item.kind === 'image'}>
                <button
                  type="button"
                  class={`block w-full bg-surface ${
                    count() === 3 && index() === 0 ? 'row-span-2' : ''
                  }`}
                  aria-label="Open picture"
                  onClick={(event) => {
                    event.stopPropagation();
                    setOpen(item.fileId);
                  }}
                >
                  <img
                    src={quipFileUrl(item.fileId)}
                    alt=""
                    loading="lazy"
                    class={`w-full object-cover ${
                      count() === 1
                        ? props.compact
                          ? 'max-h-48'
                          : 'max-h-96'
                        : count() === 3 && index() === 0
                          ? 'h-full'
                          : 'aspect-[4/3]'
                    }`}
                  />
                </button>
              </Match>
            </Switch>
          )}
        </For>
      </div>
      <Show when={open()}>
        {(fileId) => <Lightbox fileId={fileId()} onClose={() => setOpen()} />}
      </Show>
    </Show>
  );
}

function Lightbox(props: { fileId: string; onClose: () => void }) {
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') props.onClose();
  };
  window.addEventListener('keydown', onKey);
  onCleanup(() => window.removeEventListener('keydown', onKey));
  return (
    <div
      role="dialog"
      aria-modal="true"
      class="fixed inset-0 z-50 flex items-center justify-center bg-scrim/80 p-4"
      onClick={(event) => {
        event.stopPropagation();
        props.onClose();
      }}
    >
      <img
        src={quipFileUrl(props.fileId)}
        alt=""
        class="max-h-full max-w-full rounded-lg object-contain"
      />
    </div>
  );
}
