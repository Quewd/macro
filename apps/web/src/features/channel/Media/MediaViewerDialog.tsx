import { DialogClosesOnNavigation } from '@components/app/mobile/close-on-navigation';
import { FileDownloadButton } from '@core/component/FileDownload';
import { Lightbox, LightboxToolbar } from '@core/component/Lightbox';
import { isMobile } from '@core/mobile/isMobile';
import {
  createFileDownload,
  type FileDownloadController,
} from '@core/util/createFileDownload';
import ChevronLeftIcon from '@icon/system/regular/caret-left.svg';
import ChevronRightIcon from '@icon/system/regular/caret-right.svg';
import { Dialog, useDialogContext } from '@kobalte/core/dialog';
import { Button, cn } from '@ui';
import { CloseIcon as XIcon } from '@ui/icons';
import { type Accessor, createMemo, onCleanup, onMount, Show } from 'solid-js';
import { mediaDownloadSource } from '../queries/static-media-download';
import type { MediaItem } from './media-items';

type MediaViewerDialogProps = {
  items: Accessor<MediaItem[]>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentIndex: Accessor<number>;
  onCurrentIndexChange: (index: number) => void;
};

function VideoViewerContent(props: {
  item: Accessor<MediaItem>;
  download: FileDownloadController;
  onPrevious?: () => void;
  onNext?: () => void;
  indexLabel?: Accessor<string>;
  navigationHidden?: boolean;
}) {
  let opener: HTMLElement | undefined;
  let content: HTMLDivElement | undefined;
  // A step button that disables itself (first or last file) would keep the
  // keyboard on a control the browser no longer sends keys to: hand it to
  // the viewer so Escape and the arrows keep working.
  const step = (go: (() => void) | undefined) => (event: MouseEvent) => {
    const button = event.currentTarget as HTMLButtonElement;
    go?.();
    queueMicrotask(() => {
      if (button.disabled || !button.isConnected) content?.focus();
    });
  };
  const dialog = useDialogContext();
  // As the image viewer does: Escape closes, the arrows step through the
  // files, except while the player has the keyboard (there they seek). Heard
  // before the app's own keys, which would act on the page underneath.
  const onKeyDown = (event: KeyboardEvent) => {
    // Keys for something stacked on top (a menu, the command palette), held
    // with a modifier (Back, Cmd+Arrow), or typed into an input are not ours.
    const target = event.target;
    const inside =
      target === document.body ||
      (target instanceof Node && content?.contains(target));
    if (
      !inside ||
      event.defaultPrevented ||
      event.isComposing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey
    )
      return;
    if (event.repeat && event.key !== 'Escape') {
      event.preventDefault();
      return;
    }
    const move =
      event.target instanceof HTMLMediaElement
        ? undefined
        : { ArrowLeft: props.onPrevious, ArrowRight: props.onNext }[event.key];
    if (event.key !== 'Escape' && !move) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') dialog.close();
    else move?.();
  };
  onMount(() => window.addEventListener('keydown', onKeyDown, true));
  onCleanup(() => window.removeEventListener('keydown', onKeyDown, true));
  const navButtonClass =
    'absolute top-1/2 -translate-y-1/2 bg-surface backdrop-blur-sm rounded-lg border border-edge p-2 shadow-md hover:bg-surface transition-colors disabled:cursor-not-allowed disabled:opacity-50';

  let swipeTouchStartX = 0;
  let swipeTouchEndX = 0;
  let isSwiping = false;

  const handleTouchStart = (e: TouchEvent) => {
    const hasNav = props.onPrevious != null || props.onNext != null;
    if (!hasNav || e.touches.length !== 1) return;
    swipeTouchStartX = e.touches[0].clientX;
    swipeTouchEndX = e.touches[0].clientX;
    isSwiping = false;
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    swipeTouchEndX = e.touches[0].clientX;
    if (Math.abs(swipeTouchStartX - swipeTouchEndX) > 30) isSwiping = true;
  };

  const handleTouchEnd = () => {
    if (isSwiping) {
      const diff = swipeTouchStartX - swipeTouchEndX;
      if (Math.abs(diff) > 50) {
        if (diff > 0) props.onNext?.();
        else props.onPrevious?.();
      }
    }
    isSwiping = false;
    swipeTouchStartX = 0;
    swipeTouchEndX = 0;
  };

  return (
    <div
      class="fixed inset-0 z-modal flex items-center justify-center"
      style={{
        'margin-top': 'max(var(--safe-top), 0.5rem)',
        'margin-bottom': 'max(var(--safe-bottom), 1.5rem)',
        'margin-left': 'max(var(--safe-left), 0.5rem)',
        'margin-right': 'max(var(--safe-right), 0.5rem)',
      }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <Dialog.Content
        ref={content}
        aria-label={props.item().title}
        class="flex items-center justify-center bg-surface"
        onOpenAutoFocus={() => {
          if (document.activeElement instanceof HTMLElement)
            opener = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          if (opener?.isConnected) {
            event.preventDefault();
            opener.focus();
          }
        }}
      >
        <div class="flex size-full items-center justify-center">
          <Show when={!props.item().notice} fallback={props.item().notice}>
            <video
              class="max-h-[80vh] max-w-[90vw] rounded-2xl bg-[black]"
              tabIndex={0}
              controls
              autoplay
              playsinline
              src={props.item().fullSrc}
              onLoadedMetadata={(event) => {
                const video = event.currentTarget;
                const at = props.item().startAt;
                if (at) video.currentTime = at;
                props.item().onLoaded?.(video.videoWidth);
              }}
              onPlaying={() => props.item().onPlaying?.()}
              onError={(event) =>
                props
                  .item()
                  .onLoadError?.(
                    event.currentTarget.currentTime,
                    event.currentTarget.error?.code ===
                      MediaError.MEDIA_ERR_NETWORK
                  )
              }
            />
          </Show>
        </div>

        <LightboxToolbar isVisible={true}>
          {props.item().actions}
          <Show when={props.item().download !== null}>
            <FileDownloadButton download={props.download} iconOnly />
          </Show>
          <Dialog.CloseButton
            aria-label="Close"
            tooltip="Close"
            as={Button}
            variant="ghost"
            size="icon-md"
          >
            <XIcon class="size-4 touch:size-6 shrink-0 pointer-events-none" />
          </Dialog.CloseButton>
        </LightboxToolbar>

        <Show when={props.indexLabel}>
          <div
            class="absolute top-4 left-4 rounded-lg border border-edge bg-surface px-3 py-1.5 shadow-md"
            style={{ 'z-index': 'calc(var(--z-index-modal) + 1)' }}
          >
            <span class="text-sm font-medium text-ink">
              {props.indexLabel?.()}
            </span>
          </div>
        </Show>

        <Show when={!isMobile() && !props.navigationHidden}>
          <button
            class={cn(navButtonClass, 'left-4')}
            style={{ 'z-index': 'calc(var(--z-index-modal) + 1)' }}
            onClick={step(props.onPrevious)}
            disabled={!props.onPrevious}
            aria-label="Previous media"
          >
            <ChevronLeftIcon class="size-5 text-ink" />
          </button>

          <button
            class={cn(navButtonClass, 'right-4')}
            style={{ 'z-index': 'calc(var(--z-index-modal) + 1)' }}
            onClick={step(props.onNext)}
            disabled={!props.onNext}
            aria-label="Next media"
          >
            <ChevronRightIcon class="size-5 text-ink" />
          </button>
        </Show>
      </Dialog.Content>
    </div>
  );
}

export function MediaViewerDialog(props: MediaViewerDialogProps) {
  const currentItem = createMemo(() => props.items()[props.currentIndex()]);
  const download = createFileDownload(() => {
    const item = currentItem();
    if (item?.kind !== 'video' || item.download === null) return undefined;
    return item.download ?? mediaDownloadSource(item);
  });
  const hasPrevious = () => props.currentIndex() > 0;
  const hasNext = () => props.currentIndex() < props.items().length - 1;
  const hasMultipleItems = () => props.items().length > 1;
  const indexLabel = () =>
    `${props.currentIndex() + 1}/${props.items().length}`;

  const navigatePrevious = () => {
    if (!hasPrevious()) return;
    props.onCurrentIndexChange(props.currentIndex() - 1);
  };

  const navigateNext = () => {
    if (!hasNext()) return;
    props.onCurrentIndexChange(props.currentIndex() + 1);
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) download.cancel();
        props.onOpenChange(open);
      }}
    >
      <DialogClosesOnNavigation />
      <Dialog.Portal>
        <Dialog.Overlay class="fixed inset-0 z-modal scrim-glass" />
        <Show when={currentItem()}>
          {(item) => (
            <Show
              when={item().kind === 'image' && !item().notice}
              fallback={
                <VideoViewerContent
                  item={item}
                  download={download}
                  onPrevious={hasPrevious() ? navigatePrevious : undefined}
                  onNext={hasNext() ? navigateNext : undefined}
                  indexLabel={hasMultipleItems() ? indexLabel : undefined}
                  navigationHidden={!hasMultipleItems()}
                />
              }
            >
              <Lightbox
                src={() => item().fullSrc}
                imageId={() => item().id}
                label={item().title}
                onError={() => item().onLoadError?.(0, false)}
                actions={item().actions}
                imageActions={item().download !== null}
                getBlob={item().getBlob}
                onPrevious={hasPrevious() ? navigatePrevious : undefined}
                onNext={hasNext() ? navigateNext : undefined}
                navigationHidden={!hasMultipleItems()}
                indexLabel={hasMultipleItems() ? indexLabel : undefined}
              />
            </Show>
          )}
        </Show>
      </Dialog.Portal>
    </Dialog>
  );
}
