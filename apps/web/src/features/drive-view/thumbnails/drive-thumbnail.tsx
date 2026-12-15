import { quewdFileThumbnailKind } from '@app/features/quewd-data/imported-media';
import type { QuewdFile } from '@app/features/quewd-data/model';
import type { EntityData } from '@entity';
import { cn } from '@ui';
import {
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  onCleanup,
  Show,
} from 'solid-js';
import { driveItemKind } from '../core/drive-items';
import { thumbnailKey, thumbnailUrls } from './thumbnail-url-cache';

/** Videos decoded for a still at once; each is released straight after. */
const MAX_FRAME_DECODES = 3;
let activeDecodes = 0;
const decodeQueue: Array<() => void> = [];
async function withDecodeSlot<T>(run: () => Promise<T>): Promise<T> {
  if (activeDecodes >= MAX_FRAME_DECODES)
    await new Promise<void>((resolve) => decodeQueue.push(resolve));
  activeDecodes++;
  try {
    return await run();
  } finally {
    activeDecodes--;
    decodeQueue.shift()?.();
  }
}

/** Draws one early frame of a video into the canvas. Fetches metadata and the
 * first frame only (the browser range-requests it); never the whole file. */
function drawVideoFrame(url: string, canvas: HTMLCanvasElement) {
  return withDecodeSlot(
    () =>
      new Promise<boolean>((resolve) => {
        const video = document.createElement('video');
        let finished = false;
        const finish = (ok: boolean) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          video.removeAttribute('src');
          video.load();
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), 15_000);
        video.muted = true;
        video.preload = 'metadata';
        video.playsInline = true;
        video.addEventListener('error', () => finish(false), { once: true });
        video.addEventListener(
          'loadedmetadata',
          () => {
            video.addEventListener(
              'seeked',
              () => {
                const w = video.videoWidth;
                const h = video.videoHeight;
                if (!w || !h) return finish(false);
                const scale = Math.min(1, 480 / w);
                canvas.width = Math.round(w * scale);
                canvas.height = Math.round(h * scale);
                canvas
                  .getContext('2d')
                  ?.drawImage(video, 0, 0, canvas.width, canvas.height);
                finish(true);
              },
              { once: true }
            );
            video.currentTime = Math.min(0.1, video.duration || 0.1);
          },
          { once: true }
        );
        video.src = url;
      })
  );
}

/**
 * The real picture or first video frame of an image/video document or
 * imported file, drawn over the kind glyph (`fallback`), which stays whenever
 * there is nothing to show: other kinds, no access, a failed load, an image
 * too large to load for a tile. Starts only once the tile is near the
 * viewport. A tile reused for another file starts over and can never show the
 * previous file's picture.
 */
export function DriveThumbnail(props: {
  entity?: EntityData;
  quewdFile?: QuewdFile;
  fallback: JSX.Element;
  class?: string;
}) {
  /** What to load for this tile now: a cache key and the media kind, if any. */
  const spec = createMemo(() => {
    const file = props.quewdFile;
    if (file)
      return {
        key: thumbnailKey({ kind: 'quewd', id: file.id }),
        media: quewdFileThumbnailKind(file),
      };
    const entity = props.entity;
    if (entity?.type !== 'document')
      return { key: undefined, media: undefined };
    const kind = driveItemKind(entity);
    return {
      key: thumbnailKey({ kind: 'document', id: entity.id }),
      media: kind === 'image' || kind === 'video' ? kind : undefined,
    } as const;
  });
  const isImage = () => spec().media === 'image';
  const isVideo = () => spec().media === 'video';

  const [near, setNear] = createSignal(false);
  const [url, setUrl] = createSignal<string>();
  const [ready, setReady] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let canvas: HTMLCanvasElement | undefined;
  let retried = false;

  const observe = (el: HTMLDivElement) => {
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: '300px' }
    );
    io.observe(el);
    onCleanup(() => io.disconnect());
  };

  createEffect(
    on(
      () => [near(), spec().key, spec().media] as const,
      async ([isNear, key, media]) => {
        setReady(false);
        setFailed(false);
        setUrl(undefined);
        if (canvas) canvas.width = 0; // drop the previous file's frame
        retried = false;
        if (!isNear || !key || !media) return;
        const signed = await thumbnailUrls.get(key);
        // The tile may have been reused for another file while we waited.
        if (spec().key !== key) return;
        if (!signed) return setFailed(true);
        if (media === 'video' && canvas) {
          const ok = await drawVideoFrame(signed, canvas);
          if (spec().key === key) ok ? setReady(true) : setFailed(true);
        } else setUrl(signed);
      }
    )
  );

  const onImageError = () => {
    const key = spec().key;
    if (!key || retried) return setFailed(true);
    retried = true; // the signed URL may have expired early: refresh once
    thumbnailUrls.forget(key);
    void thumbnailUrls.get(key).then((fresh) => {
      if (spec().key !== key) return;
      fresh ? setUrl(fresh) : setFailed(true);
    });
  };

  return (
    <div
      ref={observe}
      class={cn(
        'relative flex size-full items-center justify-center',
        props.class
      )}
      data-drive-thumbnail={ready() ? 'ready' : failed() ? 'failed' : 'pending'}
    >
      <Show when={!ready()}>{props.fallback}</Show>
      <Show when={isImage() && url() && !failed()}>
        <img
          src={url()}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setReady(true)}
          onError={onImageError}
          class={cn(
            'absolute inset-0 size-full object-cover transition-opacity duration-150',
            ready() ? 'opacity-100' : 'opacity-0'
          )}
        />
      </Show>
      <Show when={isVideo()}>
        <canvas
          ref={canvas}
          aria-hidden="true"
          class={cn(
            'absolute inset-0 size-full object-cover transition-opacity duration-150',
            ready() ? 'opacity-100' : 'opacity-0'
          )}
        />
      </Show>
    </div>
  );
}
