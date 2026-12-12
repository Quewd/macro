import { t } from '@app/lib/i18n';
import XIcon from '@phosphor/x.svg';
import { A } from '@solidjs/router';
import { Button } from '@ui/components/Button';
import { Dialog } from '@ui/components/Dialog';
import { cn } from '@ui/utils/classname';
import { For, type JSX, Show } from 'solid-js';
import type { PublicPortfolioItem } from '../data/public-data';

/** One portfolio video at full size, with sound and controls, and its details. */
export function VideoViewer(props: {
  item: PublicPortfolioItem;
  /** Null when no address can play: the poster shows, with a note. */
  src: string | null;
  poster: string | null;
  creatorHref: string | null;
  /** Starts silent, as quewd.com's Explore does; the controls turn sound on. */
  muted?: boolean;
  /** Buttons under the video (Explore's Recreate and Share). */
  actions?: JSX.Element;
  onClose: () => void;
}) {
  const tall = () => props.item.height > props.item.width;
  const details = () =>
    [
      [t('publicSite.viewer_client'), props.item.client],
      [t('publicSite.viewer_type'), props.item.videoType],
      [t('publicSite.viewer_format'), props.item.format],
    ].filter((row): row is [string, string] => Boolean(row[1]));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      aria-label={props.item.title}
      class="w-[min(64rem,calc(100vw-2rem))] max-w-none p-0"
    >
      <div
        class="flex max-h-[85dvh] flex-col overflow-y-auto @container"
        data-testid="public-video-viewer"
      >
        <div class="flex items-center justify-between gap-3 px-4 py-3">
          <div class="flex min-w-0 flex-col">
            <Dialog.Title class="truncate font-semibold text-base text-ink">
              {props.item.title}
            </Dialog.Title>
            <Show when={props.item.client}>
              <span class="truncate text-ink-muted text-sm">
                {props.item.client}
              </span>
            </Show>
          </div>
          <Button
            variant="ghost"
            size="icon-md"
            aria-label={t('publicSite.viewer_close')}
            onClick={() => props.onClose()}
            data-testid="public-video-viewer-close"
          >
            <XIcon />
          </Button>
        </div>
        <div class="relative flex justify-center bg-page">
          <Show
            when={props.src}
            fallback={
              <div
                class={cn(
                  'relative flex max-h-[65dvh] items-center justify-center bg-page',
                  tall() ? 'aspect-[9/16] h-[65dvh]' : 'aspect-video w-full'
                )}
                data-testid="public-video-cant-play"
              >
                <Show when={props.poster}>
                  {(poster) => (
                    <img
                      src={poster()}
                      alt=""
                      class="absolute inset-0 size-full object-cover opacity-40"
                    />
                  )}
                </Show>
                <p class="relative px-6 text-center text-ink text-sm">
                  {t('publicSite.viewer_cantPlay')}
                </p>
              </div>
            }
          >
            {(src) => (
              <video
                class={cn(
                  'block max-h-[65dvh] bg-page',
                  tall() ? 'aspect-[9/16] h-[65dvh]' : 'aspect-video w-full'
                )}
                src={src()}
                poster={props.poster ?? undefined}
                controls
                autoplay
                muted={props.muted}
                playsinline
                data-testid="public-video-player"
              />
            )}
          </Show>
        </div>
        <div class="flex flex-col gap-3 px-4 py-4 text-sm">
          <Show when={props.actions}>
            <div class="flex flex-wrap items-center gap-2">{props.actions}</div>
          </Show>
          <Show when={props.item.description}>
            <p class="text-ink-muted">{props.item.description}</p>
          </Show>
          <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
            <For each={details()}>
              {([label, value]) => (
                <>
                  <dt class="text-ink-muted">{label}</dt>
                  <dd class="text-ink">{value}</dd>
                </>
              )}
            </For>
            <Show when={props.creatorHref && props.item.creator?.name}>
              <dt class="text-ink-muted">{t('publicSite.viewer_by')}</dt>
              <dd>
                <A
                  href={props.creatorHref ?? ''}
                  class="text-accent underline-offset-2 hover:underline"
                >
                  {props.item.creator?.name}
                </A>
              </dd>
            </Show>
          </dl>
        </div>
      </div>
    </Dialog>
  );
}
