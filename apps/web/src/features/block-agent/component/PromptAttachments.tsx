/**
 * The files sent with a prompt: equal squares in a row above the words. Images
 * and videos open one viewer that steps through all of them; other files open
 * themselves.
 */

import { MediaViewerDialog } from '@channel/Media/MediaViewerDialog';
import type { MediaItem } from '@channel/Media/media-items';
import FileIcon from '@icon/system/regular/file.svg';
import PlayIcon from '@icon/system/regular/play.svg';
import type { MessagePart } from '@service-agent-fold/generated/types';
import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  attachmentMedium,
  mediaItemFromAttachment,
} from './parts/AttachmentPart';

type Attachment = Extract<MessagePart, { kind: 'attachment' }>;

const SQUARE =
  'relative flex size-30 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-edge bg-surface';

export function PromptAttachments(props: { parts: MessagePart[] }) {
  const files = createMemo(() =>
    props.parts.filter((part): part is Attachment => part.kind === 'attachment')
  );
  const media = createMemo(() =>
    files().flatMap((part): MediaItem[] => {
      const item = mediaItemFromAttachment(part);
      return item ? [item] : [];
    })
  );
  const [index, setIndex] = createSignal(0);
  const [open, setOpen] = createSignal(false);
  const show = (part: Attachment) => {
    setIndex(media().findIndex((item) => item.fullSrc === part.uri));
    setOpen(true);
  };

  return (
    <Show when={files().length > 0}>
      <div
        class="ph-no-capture flex max-w-[85%] flex-wrap justify-end gap-2"
        data-prompt-attachments
      >
        <For each={files()}>
          {(part) => (
            <Show
              when={attachmentMedium(part) !== 'file'}
              fallback={
                <a
                  href={part.uri}
                  target="_blank"
                  rel="noreferrer"
                  title={part.name}
                  class={`${SQUARE} flex-col gap-2 p-2 text-xs text-ink-muted hover:text-ink`}
                >
                  <FileIcon class="size-7" />
                  <span class="line-clamp-2 break-all text-center">
                    {part.name}
                  </span>
                </a>
              }
            >
              <button
                type="button"
                title={part.name}
                aria-label={`Open ${part.name}`}
                class={SQUARE}
                onClick={() => show(part)}
              >
                <Show
                  when={attachmentMedium(part) === 'video'}
                  fallback={
                    <img
                      src={mediaItemFromAttachment(part)?.src}
                      alt={part.name}
                      loading="lazy"
                      class="size-full object-cover"
                    />
                  }
                >
                  <video
                    src={part.uri}
                    preload="metadata"
                    muted
                    class="size-full object-cover"
                  />
                  <PlayIcon class="absolute size-7 text-white drop-shadow" />
                </Show>
              </button>
            </Show>
          )}
        </For>
      </div>
      <Show when={media().length > 0}>
        <MediaViewerDialog
          items={media}
          open={open()}
          onOpenChange={setOpen}
          currentIndex={index}
          onCurrentIndexChange={setIndex}
        />
      </Show>
    </Show>
  );
}
