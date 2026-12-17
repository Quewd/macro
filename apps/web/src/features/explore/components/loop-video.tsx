import { cn } from '@ui/utils/classname';
import { createEffect, on, onCleanup } from 'solid-js';
import { releaseLoopSlot, requestLoopSlot } from '../core/loop-budget';
import { useExploreVideo } from '../explore-video-context';

/** How far outside the viewport a loop may queue to play as it scrolls in. */
const PRELOAD_MARGIN = '150px 0px';
/** Ratios the observer reports, so the budget can rank tiles by visibility. */
const VISIBILITY_THRESHOLDS = [0, 0.25, 0.5, 0.75, 1];
/** How far down the page a section's posters are fetched ahead of the reader. */
const POSTER_MARGIN = '800px 0px';

/**
 * A muted, looping, autoplaying tile video. The poster shows first, fetched when
 * the tile's section is near the screen (by section, so a sideways row has all
 * of its posters before it is swiped); the file is
 * attached only when the tile wins a play slot from the shared loop budget (so a
 * page of 4K loops never streams more than a few at once) and pauses when it
 * leaves the viewport, loses its slot, or a video opens over the page. If the
 * file fails, or the viewer asked for reduced motion, the poster stays.
 */
export function LoopVideo(props: {
  src: string;
  poster: string;
  class?: string;
}) {
  const id = Symbol('loop-tile');
  let observer: IntersectionObserver | undefined;
  let posterObserver: IntersectionObserver | undefined;
  onCleanup(() => {
    observer?.disconnect();
    posterObserver?.disconnect();
    releaseLoopSlot(id);
  });

  const { isOpen } = useExploreVideo();

  const attach = (video: HTMLVideoElement) => {
    // Muted must be a property before play(), or autoplay is refused.
    video.muted = true;
    video.defaultMuted = true;
    if (typeof IntersectionObserver === 'undefined') {
      video.poster = props.poster;
    } else {
      posterObserver = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          video.poster = props.poster;
          posterObserver?.disconnect();
        },
        { rootMargin: POSTER_MARGIN }
      );
      // The ref runs before the tile is in the page: find its section after.
      queueMicrotask(() =>
        posterObserver?.observe(video.closest('section') ?? video)
      );
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let near = false;
    let ratio = 0;
    const start = () => {
      if (!video.getAttribute('src')) video.src = props.src;
      video.play().catch(() => {
        // Refused autoplay (power saving): the poster stays.
      });
    };
    const stop = () => {
      if (!video.paused) video.pause();
    };

    const sync = () => {
      if (near && !isOpen()) {
        requestLoopSlot(id, { ratio, start, stop });
      } else {
        stop();
        releaseLoopSlot(id);
      }
    };
    createEffect(on(isOpen, sync, { defer: true }));

    observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        near = entry.isIntersecting;
        ratio = entry.intersectionRatio;
        sync();
      },
      { rootMargin: PRELOAD_MARGIN, threshold: VISIBILITY_THRESHOLDS }
    );
    observer.observe(video);
  };

  return (
    <video
      ref={attach}
      class={cn('size-full object-cover', props.class)}
      muted
      loop
      playsinline
      preload="none"
      disablepictureinpicture
      disableremoteplayback
      aria-hidden="true"
      tabIndex={-1}
    />
  );
}
