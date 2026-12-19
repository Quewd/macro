import { t } from '@app/lib/i18n';
import { Button } from '@ui';
import {
  createEffect,
  createSignal,
  For,
  Index,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import type { TileMedia } from '../core/explore-model';
import {
  cardPose,
  clipTitle,
  HERO_CATEGORIES,
  type HeroClip,
  ringOffset,
  stageClips,
} from '../core/hero-catalog';
import { useExploreVideo } from '../explore-video-context';

/** The hero's own files, served from `public/explore/hero/`. */
export function heroAsset(file: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
  return `${base}explore/hero/${file}`;
}

const PLUS_PATH =
  'M228,128a12,12,0,0,1-12,12H140v76a12,12,0,0,1-24,0V140H40a12,12,0,0,1,0-24h76V40a12,12,0,0,1,24,0v76h76A12,12,0,0,1,228,128Z';
const SLIDERS_PATH =
  'M40,92H70.06a36,36,0,0,0,67.88,0H216a12,12,0,0,0,0-24H137.94a36,36,0,0,0-67.88,0H40a12,12,0,0,0,0,24Zm64-24A12,12,0,1,1,92,80,12,12,0,0,1,104,68Zm112,96H201.94a36,36,0,0,0-67.88,0H40a12,12,0,0,0,0,24h94.06a36,36,0,0,0,67.88,0H216a12,12,0,0,0,0-24Zm-48,24a12,12,0,1,1,12-12A12,12,0,0,1,168,188Z';
const ARROW_PATH =
  'M224.49,136.49l-72,72a12,12,0,0,1-17-17L187,140H40a12,12,0,0,1,0-24H187L135.51,64.48a12,12,0,0,1,17-17l72,72A12,12,0,0,1,224.49,136.49Z';
const PREVIOUS_PATH =
  'M168.49,199.51a12,12,0,0,1-17,17l-80-80a12,12,0,0,1,0-17l80-80a12,12,0,0,1,17,17L97,128Z';
const NEXT_PATH =
  'M184.49,136.49l-80,80a12,12,0,0,1-17-17L159,128,87.51,56.49a12,12,0,1,1,17-17l80,80A12,12,0,0,1,184.49,136.49Z';

function Glyph(props: { path: string }) {
  return (
    <svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
      <path d={props.path} />
    </svg>
  );
}

/** The white glass swirl on the blue keys. */
export function KeySwirl() {
  return <img class="key-swirl" src={heroAsset('glass-swirl.png')} alt="" />;
}

/**
 * Explore's hero (Eric's design): the pill, the headline, the composer, the
 * category chips and the 3D stage that shuffles the picked category's clips.
 * Every action goes through the view's handlers, so the public page can send
 * a visitor to Sign up first.
 */
export function ExploreHero(props: {
  onGenerate: (prompt: string) => void;
  onRecreate: (clip: HeroClip) => void;
  /** A click on the front card: the clip opens over the page. */
  onOpen: (clip: HeroClip) => void;
  onMore: () => void;
  /** A clip's file and poster; null while the portfolio loads. */
  mediaOf: (clip: HeroClip) => TileMedia | null;
}) {
  const [picked, setPicked] = createSignal(0);
  const [prompt, setPrompt] = createSignal('');
  let composer!: HTMLTextAreaElement;
  const category = () => HERO_CATEGORIES[picked()];
  const placeholder = () => category()?.prompt ?? '';
  const generate = () => props.onGenerate(prompt().trim() || placeholder());

  return (
    <section class="explore-hero" data-testid="explore-hero">
      <div class="hero-column">
        <button
          type="button"
          class="hero-pill"
          onClick={() => composer.focus()}
          data-testid="explore-hero-pill"
        >
          <b>{t('explore.hero_new')}</b>
          {t('explore.hero_pill')}
          <Glyph path={ARROW_PATH} />
        </button>
        <h1>
          {t('explore.hero_title_lead')}{' '}
          <span>{t('explore.hero_title_glow')}</span>
        </h1>
        <p class="hero-sub">{t('explore.hero_sub')}</p>

        <div class="hero-composer quewd-graphite">
          <textarea
            ref={composer}
            aria-label={t('explore.hero_prompt_label')}
            placeholder={placeholder()}
            value={prompt()}
            onInput={(e) => setPrompt(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                generate();
              }
            }}
            data-testid="explore-hero-prompt"
            data-explore-href="generate"
          />
          <div class="composer-bar">
            <Button
              variant="accent"
              finish="key"
              keySize="icon"
              aria-label={t('explore.hero_add_file')}
              onClick={generate}
            >
              <Glyph path={PLUS_PATH} />
            </Button>
            <Button
              variant="accent"
              finish="key"
              keySize="sm"
              onClick={generate}
            >
              <img src={heroAsset('quewd-badge.webp')} alt="" />
              {t('explore.hero_auto')}
            </Button>
            <Button
              variant="accent"
              finish="key"
              keySize="icon"
              aria-label={t('explore.hero_settings')}
              onClick={generate}
            >
              <Glyph path={SLIDERS_PATH} />
            </Button>
            <Button
              variant="accent"
              finish="key-brand"
              onClick={generate}
              data-testid="explore-hero-generate"
            >
              <KeySwirl />
              {t('explore.hero_generate')}
            </Button>
          </div>
        </div>

        <div class="hero-categories" data-testid="explore-hero-categories">
          <For each={HERO_CATEGORIES}>
            {(item, index) => (
              <button
                type="button"
                class="hero-category"
                aria-pressed={picked() === index()}
                onClick={() => setPicked(index())}
              >
                {item.name} <em>{item.clips.length}</em>
              </button>
            )}
          </For>
          <button
            type="button"
            class="hero-category"
            data-more=""
            onClick={() => props.onMore()}
          >
            {t('explore.hero_more')}
          </button>
        </div>

        <HeroStage
          picked={picked()}
          mediaOf={props.mediaOf}
          onRecreate={props.onRecreate}
          onOpen={props.onOpen}
        />
      </div>
    </section>
  );
}

/** How long the cards' own pictures have the connection to themselves. */
const FIRST_VIDEOS_MS = 1500;
/** The longest the neighbours wait for the front card's video. */
const NEIGHBOURS_AFTER_MS = 4000;
const SHUFFLE_FIRST_MS = 900;
const SHUFFLE_REST_MS = 2800;
const SHUFFLE_RESUME_MS = 2500;

/**
 * The card ring. Every few seconds it shuffles: fast flips with a motion blur
 * that slow down and land on a random card, which grows and plays. Hovering or
 * stepping holds it; leaving lets it go again. A click brings a card to the
 * front; a click on the front card opens it.
 */
function HeroStage(props: {
  picked: number;
  mediaOf: (clip: HeroClip) => TileMedia | null;
  onRecreate: (clip: HeroClip) => void;
  onOpen: (clip: HeroClip) => void;
}) {
  const { isOpen } = useExploreVideo();
  const clips = () => stageClips(HERO_CATEGORIES, props.picked);
  const [front, setFront] = createSignal(0);
  const [spinning, setSpinning] = createSignal(false);
  const videos: HTMLVideoElement[] = [];
  let stage!: HTMLDivElement;
  let rig!: HTMLDivElement;
  let timer = 0;
  let hold = false;
  const still = () =>
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches;

  /**
   * The front card and its two neighbours play; every other card is its poster
   * only. A card's 4K file (tens of MB) is attached when it plays and dropped
   * when it stops: a paused video keeps downloading, and eleven of them kept the
   * connection from the posters, the open video and the click.
   */
  const frontPlaying = () => {
    const frontVideo = videos[front()];
    return !frontVideo || frontVideo.readyState >= 3 || neighboursDue;
  };
  let neighboursDue = false;
  let neighbourTimer = 0;
  // Nothing attaches a file before the posters have had the line: the data
  // arriving, a flip of the ring and the first timer all call syncVideos.
  let videosAllowed = false;
  const syncVideos = () => {
    if (!videosAllowed) return;
    const count = clips().length;
    const frontVideo = videos[front()];
    if (frontVideo && frontVideo.readyState < 3 && !neighboursDue) {
      frontVideo.addEventListener('canplay', syncVideos, { once: true });
      window.clearTimeout(neighbourTimer);
      neighbourTimer = window.setTimeout(() => {
        neighboursDue = true;
        syncVideos();
      }, NEIGHBOURS_AFTER_MS);
    } else if (frontVideo && frontVideo.readyState >= 3) {
      neighboursDue = false;
    }
    videos.forEach((video, index) => {
      if (!video) return;
      const near =
        !isOpen() &&
        !spinning() &&
        Math.abs(ringOffset(index, front(), count)) <= 1;
      const clip = clips()[index];
      const isFrontCard = index === front();
      // The neighbours wait for the front card's first frames, so a slow
      // connection spends itself on the card that is growing, not three at once.
      const waits = !isFrontCard && !frontPlaying();
      const src = near && !waits && clip ? props.mediaOf(clip)?.src : undefined;
      if (src) {
        if (video.getAttribute('src') !== src) video.src = src;
        video.play()?.catch(() => undefined);
        return;
      }
      video.pause();
      if (video.getAttribute('src')) {
        video.removeAttribute('src');
        video.load();
      }
    });
  };
  const show = (index: number) => {
    setFront(index);
    syncVideos();
  };
  const step = (by: number) => {
    const count = clips().length;
    show((front() + by + count) % count);
  };
  const later = (ms: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(shuffle, ms);
  };
  function shuffle() {
    if (hold || isOpen() || stage.matches(':hover') || still()) {
      later(1500);
      return;
    }
    const count = clips().length;
    let target = front();
    while (count > 1 && target === front())
      target = Math.floor(Math.random() * count);
    // Scroll the short way to the target: a few cards glide past (each with the
    // ring's depth + scale parallax), easing to a stop. No motion blur.
    const steps = (target - front() + count) % count || count;
    let done = 0;
    setSpinning(true);
    const flip = () => {
      const gap = 300 + (done / steps) ** 2 * 240;
      step(1);
      done++;
      if (done < steps) timer = window.setTimeout(flip, gap);
      else
        timer = window.setTimeout(() => {
          setSpinning(false);
          syncVideos();
          later(SHUFFLE_REST_MS);
        }, gap);
    };
    flip();
  }
  const holdAt = (index: number) => {
    hold = true;
    window.clearTimeout(timer);
    setSpinning(false);
    show(index);
  };

  const pick = (index: number, isFront: boolean) => {
    holdAt(index);
    const clip = clips()[index];
    if (isFront && clip) props.onOpen(clip);
  };
  /** The front card's file: it changes with the category, and once the portfolio loads. */
  const frontSrc = () => {
    const clip = clips()[front()];
    return clip && props.mediaOf(clip)?.src;
  };
  createEffect(on([isOpen, frontSrc], syncVideos, { defer: true }));

  onMount(() => {
    // The posters first: the cards' videos start once they have had the line.
    const firstVideos = window.setTimeout(() => {
      videosAllowed = true;
      syncVideos();
    }, FIRST_VIDEOS_MS);
    onCleanup(() => {
      window.clearTimeout(firstVideos);
      window.clearTimeout(neighbourTimer);
    });
    later(SHUFFLE_FIRST_MS);
    // A slight 3D tilt that follows the pointer.
    let tx = 0;
    let ty = 0;
    let rx = 0;
    let ry = 0;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      tx = e.clientX / innerWidth - 0.5;
      ty = e.clientY / innerHeight - 0.5;
    };
    const loop = () => {
      rx += (ty - rx) * 0.06;
      ry += (tx - ry) * 0.06;
      rig.style.transform = `rotateX(${(-rx * 5).toFixed(2)}deg) rotateY(${(ry * 7).toFixed(2)}deg)`;
      frame = requestAnimationFrame(loop);
    };
    if (!still()) {
      window.addEventListener('pointermove', onMove, { passive: true });
      frame = requestAnimationFrame(loop);
    }
    onCleanup(() => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
    });
  });

  return (
    <div
      ref={stage}
      class="hero-stage"
      data-testid="explore-hero-stage"
      onPointerLeave={() => {
        if (!hold) return;
        hold = false;
        later(SHUFFLE_RESUME_MS);
      }}
    >
      <div class="stage-floor" />
      <div ref={rig} class="stage-rig" data-spinning={spinning() || undefined}>
        <Index each={clips()}>
          {(clip, index) => {
            const pose = () =>
              cardPose(ringOffset(index, front(), clips().length), spinning());
            const isFront = () => index === front() && !spinning();
            const media = () => props.mediaOf(clip());
            return (
              <div
                role="button"
                tabindex={pose().hidden ? -1 : 0}
                class="stage-card"
                data-front={isFront() || undefined}
                data-testid="explore-hero-card"
                aria-label={clipTitle(clip())}
                style={{
                  transform: `translateX(${pose().x}px) translateZ(${pose().z}px) rotateY(${pose().rotateY}deg) scale(${pose().scale})`,
                  opacity: pose().opacity,
                  filter:
                    `${pose().blur ? 'blur(4px) ' : ''}${pose().brightness < 1 ? `brightness(${pose().brightness})` : ''}`.trim() ||
                    'none',
                  'z-index': pose().zIndex,
                  'pointer-events': pose().hidden ? 'none' : 'auto',
                }}
                onClick={() => pick(index, isFront())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    pick(index, isFront());
                  }
                }}
              >
                <Show when={media()}>
                  {(shown) => (
                    <img alt="" decoding="async" src={shown().poster} />
                  )}
                </Show>
                <video
                  ref={(el) => {
                    videos[index] = el;
                  }}
                  muted
                  loop
                  playsinline
                  preload="auto"
                />
                <Button
                  variant="accent"
                  finish="key-brand"
                  keySize="xs"
                  class="card-recreate"
                  tabindex={isFront() ? 0 : -1}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onRecreate(clip());
                  }}
                  data-testid="explore-hero-recreate"
                >
                  <KeySwirl />
                  {t('explore.hero_recreate')}
                </Button>
                <span class="card-caption">
                  <b>{clipTitle(clip())}</b>
                </span>
              </div>
            );
          }}
        </Index>
      </div>
      <Button
        variant="accent"
        finish="key"
        class="stage-arrow absolute"
        keySize="round"
        data-side="previous"
        aria-label={t('explore.hero_previous')}
        onClick={() => {
          holdAt((front() - 1 + clips().length) % clips().length);
        }}
      >
        <Glyph path={PREVIOUS_PATH} />
      </Button>
      <Button
        variant="accent"
        finish="key"
        class="stage-arrow absolute"
        keySize="round"
        data-side="next"
        aria-label={t('explore.hero_next')}
        onClick={() => {
          holdAt((front() + 1) % clips().length);
        }}
      >
        <Glyph path={NEXT_PATH} />
      </Button>
    </div>
  );
}
