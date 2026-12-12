import { cn } from '@ui/utils/classname';
import { createEffect, on, onCleanup } from 'solid-js';
import { useExploreVideo } from '../explore-video-context';

/** How far outside the viewport a loop starts loading, so it plays as it scrolls in. */
const PRELOAD_MARGIN = '400px 0px';

/**
 * A muted, looping, autoplaying tile video. The poster shows first; the file
 * is attached only once the tile nears the viewport and pauses when it
 * leaves, so a page of loops never decodes more than the visible ones. Loops
 * also rest while a video is open over the page. If the
 * file fails, or the viewer asked for reduced motion, the poster stays.
 */
export function LoopVideo(props: {
  src: string;
  poster: string;
  class?: string;
}) {
  let observer: IntersectionObserver | undefined;
  onCleanup(() => observer?.disconnect());

  const { isOpen } = useExploreVideo();

  const attach = (video: HTMLVideoElement) => {
    // Muted must be a property before play(), or autoplay is refused.
    video.muted = true;
    video.defaultMuted = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let near = false;
    const sync = () => {
      if (near && !isOpen()) {
        if (!video.getAttribute('src')) video.src = props.src;
        video.play().catch(() => {
          // Refused autoplay (power saving): the poster stays.
        });
      } else if (!video.paused) {
        video.pause();
      }
    };
    createEffect(on(isOpen, sync, { defer: true }));
    observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        near = entry.isIntersecting;
        sync();
      },
      { rootMargin: PRELOAD_MARGIN }
    );
    observer.observe(video);
  };

  return (
    <video
      ref={attach}
      class={cn('size-full object-cover', props.class)}
      poster={props.poster}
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
