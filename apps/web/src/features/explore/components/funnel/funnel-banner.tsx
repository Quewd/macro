import { t } from '@app/lib/i18n';
import {
  createEffect,
  createSignal,
  For,
  type JSXElement,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import type { FunnelMedia, TileMedia } from '../../core/explore-model';
import { FUNNEL_ROOM } from '../../core/funnel-scene';
import { LoopVideo } from '../loop-video';
import styles from './funnel-banner.module.css';
import { FunnelFx } from './funnel-fx';
import { FunnelWater } from './funnel-water';

/** Pointer parallax: travel per unit of depth at the band's edge, and the ease per frame. */
const PARALLAX_PX = 14;
const PARALLAX_EASE = 0.08;
const FLOW_STEP_MS = 2400;

const prefersStill = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Full Funnel: the metal headline with its cyan light sweep, then the
 * package's videos (ten ads in a ring of light, the sales letter, Book a call,
 * the thank-you video) floating on moving brand-blue water, with the funnel,
 * the revenue curve and the ad platforms around them.
 */
export function FunnelBanner(props: {
  media: FunnelMedia;
  /** The call to action under the headline. */
  action: JSXElement;
}) {
  let banner!: HTMLElement;
  const { armed, entered, paused, still } = createScene(() => banner);
  const step = createFlowStep(() => entered() && !paused() && !still());
  createParallax(
    () => banner,
    () => paused() || still()
  );
  return (
    <section
      ref={banner}
      class={styles.banner}
      aria-labelledby="explore-funnel-title"
      data-testid="explore-funnel"
      data-funnel-banner=""
      data-armed={armed() ? '' : undefined}
      data-entered={entered() ? '' : undefined}
      data-paused={paused() ? '' : undefined}
      data-flow-step={(step() % 3) + 1}
    >
      <div class={styles.room} aria-hidden="true">
        <RoomGrid />
        <span class={styles.bloom} />
        <span class={styles.bloomBreath} />
        <span class={styles.light} />
      </div>
      <div class={styles.water} aria-hidden="true">
        <span class={styles.swell} data-swell="1" />
        <span class={styles.swell} data-swell="2" />
        <span class={styles.swell} data-swell="3" />
        <FunnelWater paused={paused() || still()} />
      </div>
      <FunnelFx live={entered()} paused={paused()} still={still()} />

      <div class={styles.copy}>
        <h2 id="explore-funnel-title" class={styles.title}>
          <span class={styles.titleText}>{t('explore.funnel_title')}</span>
          <span class={styles.sweep} aria-hidden="true">
            <span class={styles.sweepText}>{t('explore.funnel_title')}</span>
          </span>
        </h2>
        <p class={styles.line}>{t('explore.funnel_body')}</p>
        <div class={styles.cta}>{props.action}</div>
      </div>

      <div class={styles.panels}>
        <Stage
          kind="ads"
          index={0}
          ripples={3}
          clips={props.media.ads}
          label={t('explore.funnel_ads')}
        />
        <Connector />
        <Stage
          kind="vsl"
          index={1}
          ripples={2}
          clips={props.media.vsl ? [props.media.vsl] : []}
          label={t('explore.funnel_vsl')}
        />
        <div
          class={styles.booking}
          data-kind="booking"
          data-funnel-stage="booking"
        >
          <span class={styles.bookButton} data-funnel-frame="">
            {t('explore.funnel_call')}
          </span>
        </div>
        <Connector />
        <Stage
          kind="thanks"
          index={2}
          ripples={2}
          clips={props.media.thanks ? [props.media.thanks] : []}
          label={t('explore.funnel_thanks')}
        />
      </div>
    </section>
  );
}

/** One stage of the journey, floating in its pool of light. */
function Stage(props: {
  kind: 'ads' | 'vsl' | 'thanks';
  index: number;
  ripples: number;
  clips: readonly TileMedia[];
  label: string;
}) {
  return (
    <figure
      class={styles.panel}
      data-kind={props.kind}
      data-funnel-stage={props.kind}
      data-depth={1 + props.index * 0.2}
      data-parallax=""
      style={{ '--i': props.index }}
    >
      <span class={styles.pond} aria-hidden="true">
        <span class={styles.sphere} />
        <Show when={props.kind === 'ads'}>
          <span class={styles.ring} />
        </Show>
        <For each={Array.from({ length: props.ripples }, (_, n) => n)}>
          {(n) => <span class={styles.ripple} style={{ '--n': n }} />}
        </For>
      </span>
      <div class={styles.fly}>
        <div class={styles.float}>
          <div
            class={props.kind === 'ads' ? styles.adGrid : undefined}
            data-funnel-frame=""
          >
            <For each={props.clips}>
              {(clip, index) => (
                <div
                  class={styles.frame}
                  aria-hidden="true"
                  style={{ '--j': index() }}
                >
                  <LoopVideo src={clip.src} poster={clip.poster} />
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
      <figcaption class={styles.stageLabel}>{props.label}</figcaption>
    </figure>
  );
}

/** A phone's connector between two stacked stages: a line with a light running down it. */
function Connector() {
  return (
    <span class={styles.link} aria-hidden="true">
      <span class={styles.linkDot} />
    </span>
  );
}

function RoomGrid() {
  const { width, height, wall, lines } = FUNNEL_ROOM;
  return (
    <svg
      class={styles.grid}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect
        x={wall.x0}
        y={wall.y0}
        width={wall.x1 - wall.x0}
        height={wall.y1 - wall.y0}
        fill="none"
      />
      <For each={lines}>
        {([x1, y1, x2, y2]) => <line x1={x1} y1={y1} x2={x2} y2={y2} />}
      </For>
    </svg>
  );
}

/**
 * The band's state: `armed` while its entrance is pending (only when it starts
 * off screen, so nothing visible ever hides), `entered` once seen, `paused`
 * off screen or in a hidden tab, `still` with reduced motion.
 */
function createScene(banner: () => HTMLElement) {
  const [armed, setArmed] = createSignal(false);
  const [entered, setEntered] = createSignal(false);
  const [paused, setPaused] = createSignal(true);
  const still = prefersStill;
  onMount(() => {
    const box = banner().getBoundingClientRect();
    let onScreen = box.top < window.innerHeight && box.bottom > 0;
    setArmed(!onScreen && !still());
    const sync = () =>
      setPaused(!onScreen || document.visibilityState === 'hidden');
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        onScreen = entry.isIntersecting;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.2)
          setEntered(true);
        sync();
      },
      { threshold: [0, 0.2] }
    );
    observer.observe(banner());
    document.addEventListener('visibilitychange', sync);
    onCleanup(() => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    });
  });
  return { armed, entered, paused, still };
}

/** Moves the light along the connectors. */
function createFlowStep(active: () => boolean) {
  const [step, setStep] = createSignal(0);
  createEffect(
    on(active, (running) => {
      if (!running) return;
      const timer = setInterval(
        () => setStep((value) => value + 1),
        FLOW_STEP_MS
      );
      onCleanup(() => clearInterval(timer));
    })
  );
  return step;
}

/**
 * Shifts each layer by its depth toward the pointer. The frame loop runs only
 * while something moves, and never on touch or while the band rests.
 */
function createParallax(banner: () => HTMLElement, resting: () => boolean) {
  createEffect(
    on(resting, (rest) => {
      if (rest || !matchMedia('(hover: hover) and (pointer: fine)').matches)
        return;
      const node = banner();
      const layers = [
        ...node.querySelectorAll<HTMLElement>('[data-parallax]'),
      ].map((element) => ({
        element,
        depth: Number(element.dataset.depth) || 1,
      }));
      const target = { x: 0, y: 0 };
      const current = { x: 0, y: 0 };
      let frame = 0;
      const move = () => {
        current.x += (target.x - current.x) * PARALLAX_EASE;
        current.y += (target.y - current.y) * PARALLAX_EASE;
        for (const { element, depth } of layers)
          element.style.transform = `translate3d(${(current.x * depth * PARALLAX_PX).toFixed(2)}px, ${(current.y * depth * PARALLAX_PX).toFixed(2)}px, 0)`;
        const moving =
          Math.abs(target.x - current.x) > 0.001 ||
          Math.abs(target.y - current.y) > 0.001;
        frame = moving ? requestAnimationFrame(move) : 0;
      };
      // Measured once as the pointer arrives, never on every move.
      let box: DOMRect | null = null;
      const aim = (x: number, y: number) => {
        target.x = x;
        target.y = y;
        if (!frame) frame = requestAnimationFrame(move);
      };
      const onMove = (event: PointerEvent) => {
        box ??= node.getBoundingClientRect();
        aim(
          ((event.clientX - box.left) / box.width - 0.5) * 2,
          ((event.clientY - box.top) / box.height - 0.5) * 2
        );
      };
      const onLeave = () => {
        box = null;
        aim(0, 0);
      };
      node.addEventListener('pointermove', onMove);
      node.addEventListener('pointerleave', onLeave);
      onCleanup(() => {
        node.removeEventListener('pointermove', onMove);
        node.removeEventListener('pointerleave', onLeave);
        cancelAnimationFrame(frame);
      });
    })
  );
}
