import { t } from '@app/lib/i18n';
import CalendarCheckIcon from '@phosphor/calendar-check.svg';
import CreditCardIcon from '@phosphor/credit-card.svg';
import CurrencyIcon from '@phosphor/currency-circle-dollar.svg';
import CartIcon from '@phosphor/shopping-cart.svg';
import UserIcon from '@phosphor/user.svg';
import {
  createEffect,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import {
  FUNNEL_BRAND_MARKS,
  type FunnelBrand,
} from '../../core/funnel-brand-marks';
import {
  FALLING_LEADS,
  FUNNEL_EVENTS,
  FUNNEL_GLASS,
  FUNNEL_LOGOS,
  type FunnelMetric,
  formatGain,
  formatMetric,
  glassBody,
  glassDepth,
  METRIC_START,
  METRIC_TICKS,
  REVENUE_AREA,
  REVENUE_LINE,
  SPEND,
} from '../../core/funnel-scene';
import styles from './funnel-fx.module.css';
import { mountRollingNumber, type RollingNumber } from './rolling-number';

const SCRAMBLE_MS = 1100;
const TOAST_MS = 3800;
const TOAST_LANDS_MS = 420;
const FLOW_MS = 4600;
const CHART_CYCLE_MS = 12_000;

/** The funnel's glass: ink and the brand cyan. SVG stops cannot read CSS tokens. */
const TONES = {
  ink: '#0a58c4',
  inkDeep: '#053a7a',
  cyan: '#19c2ff',
  cyanLight: '#5fd5ff',
  cyanDim: '#1188b2',
  cyanShade: '#0b6bbf',
  highlight: '#e6f8ff',
  mouth: '#0a4a9a',
} as const;

/** Plays or holds WAAPI loops with the band. */
function setPaused(animations: readonly Animation[], paused: boolean) {
  for (const animation of animations) {
    if (paused) animation.pause();
    else animation.play();
  }
}

/**
 * The motion-graphics layer of the Full Funnel band: the five ad platforms, the
 * arc leads travel between the videos, a glass funnel (clicks, leads, sales),
 * a climbing revenue curve with a live counter, and result toasts. Numbers are
 * illustrative. Only transform and opacity animate; everything holds while the
 * band is off screen, and reduced motion shows the final frame.
 */
export function FunnelFx(props: {
  live: boolean;
  paused: boolean;
  still: boolean;
}) {
  let root!: HTMLDivElement;
  const moving = () => props.live && !props.still;
  createLiveNumbers(
    () => root,
    moving,
    () => props.paused
  );
  return (
    <div
      ref={root}
      class={styles.fx}
      aria-hidden="true"
      data-testid="explore-funnel-fx"
      data-live={props.live ? '' : undefined}
    >
      <FlowArc run={moving()} paused={props.paused} />
      <div class={styles.logos}>
        <For each={FUNNEL_LOGOS}>
          {(logo, index) => (
            <span
              class={styles.logoSlot}
              data-parallax=""
              data-depth={logo.depth}
              data-brand={logo.brand}
              style={{
                '--k': logo.k,
                '--top': `${logo.top}px`,
                '--s': `${logo.size}px`,
                '--d': `${180 + index() * 90}ms`,
                '--bob': `${5.2 + index() * 0.7}s`,
                '--bob-delay': `${-index() * 1.3}s`,
              }}
            >
              <span class={styles.pop}>
                <span class={styles.bob}>
                  <BrandIcon brand={logo.brand} />
                </span>
                <span class={styles.floor} />
              </span>
            </span>
          )}
        </For>
      </div>
      <Chip
        class={styles.chipCtr}
        label={t('explore.funnel_ctr')}
        value="3.8%"
        depth={1.1}
        delay={700}
        up
      />
      <Chip
        class={styles.chipCpa}
        label={t('explore.funnel_cpa')}
        value="$11.40"
        depth={1.4}
        delay={900}
      />
      <GlassFunnel />
      <RevenueChart run={moving()} paused={props.paused} />
      <Toasts />
    </div>
  );
}

function Chip(props: {
  class?: string;
  label: string;
  value: string;
  depth: number;
  delay: number;
  up?: boolean;
}) {
  return (
    <span
      class={`${styles.chip} ${props.class ?? ''}`}
      data-parallax=""
      data-depth={props.depth}
    >
      <span class={styles.pop} style={{ '--d': `${props.delay}ms` }}>
        <span class={styles.chipBody}>
          <span class={styles.chipLabel}>{props.label}</span>
          <span class={styles.chipValue}>{props.value}</span>
          <Arrow up={props.up} />
        </span>
      </span>
    </span>
  );
}

function BrandIcon(props: { brand: FunnelBrand }) {
  const id = createUniqueId();
  return (
    <span class={styles.icon} data-brand={props.brand}>
      <svg viewBox="0 0 24 24" class={styles.mark} aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#ffffff" />
            <stop offset="1" stop-color="#dbe9ff" />
          </linearGradient>
        </defs>
        <path
          d={FUNNEL_BRAND_MARKS[props.brand]}
          fill={props.brand === 'meta' ? `url(#${id})` : undefined}
        />
      </svg>
      <span class={styles.sheen} />
    </span>
  );
}

function Arrow(props: { up?: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      class={styles.arrow}
      data-up={props.up ? '' : undefined}
      aria-hidden="true"
    >
      <path
        d={props.up ? 'M6 2.5 10 7H7v2.5H5V7H2z' : 'M6 9.5 2 5h3V2.5h2V5h3z'}
      />
    </svg>
  );
}

// ---------- the journey arc (desktop) ----------

interface Flow {
  width: number;
  height: number;
  paths: string[];
}

interface FlowStop {
  x: number;
  y: number;
  width: number;
}

/** A stage's frame in the band, from its layout box (transforms ignored). */
function flowStop(banner: HTMLElement, kind: string): FlowStop | null {
  const panel = banner.querySelector<HTMLElement>(
    `[data-funnel-stage="${kind}"]`
  );
  const frame = panel?.querySelector<HTMLElement>('[data-funnel-frame]');
  const row = panel?.offsetParent;
  if (!panel?.offsetWidth || !frame || !(row instanceof HTMLElement))
    return null;
  return {
    x: row.offsetLeft + panel.offsetLeft,
    y: row.offsetTop + panel.offsetTop + frame.offsetHeight / 2,
    width: panel.offsetWidth,
  };
}

function flowPath(from: FlowStop, to: FlowStop): string {
  const x0 = from.x + from.width - 3;
  const x1 = to.x + 3;
  const span = x1 - x0;
  const lift = Math.min(34, span * 0.3);
  return `M${x0} ${from.y} C${x0 + span * 0.3} ${from.y - lift} ${x1 - span * 0.3} ${to.y - lift} ${x1} ${to.y}`;
}

function measureFlow(banner: HTMLElement): Flow | null {
  const stops = ['ads', 'vsl', 'booking', 'thanks'].flatMap(
    (kind) => flowStop(banner, kind) ?? []
  );
  const [ads, vsl, booking, thanks] = stops;
  if (!ads || !vsl || !booking || !thanks) return null;
  return {
    width: banner.clientWidth,
    height: banner.clientHeight,
    paths: [
      flowPath(ads, vsl),
      flowPath(vsl, booking),
      flowPath(booking, thanks),
    ],
  };
}

const FLOW_SAMPLES = 12;

/** The leads' way along the three paths, fading in and out at its ends. */
function leadFrames(paths: readonly SVGPathElement[]): Keyframe[] {
  const points = paths.flatMap((path) => {
    const length = path.getTotalLength();
    return Array.from({ length: FLOW_SAMPLES + 1 }, (_, i) =>
      path.getPointAtLength((length * i) / FLOW_SAMPLES)
    );
  });
  const last = points.length - 1;
  return points.map((point, i) => {
    const end = i === 0 || i === last;
    const nearEnd = i < 3 || i > last - 2;
    const shown = nearEnd ? 0.6 : 1;
    return {
      transform: `translate3d(${point.x.toFixed(1)}px, ${point.y.toFixed(1)}px, 0) scale(${end ? 0.4 : 1})`,
      opacity: end ? 0 : shown,
      offset: i / last,
    };
  });
}

function FlowArc(props: { run: boolean; paused: boolean }) {
  const id = createUniqueId();
  const [flow, setFlow] = createSignal<Flow | null>(null);
  let root!: HTMLDivElement;
  let animations: Animation[] = [];
  const cancel = () => {
    for (const animation of animations) animation.cancel();
    animations = [];
  };
  onMount(() => {
    const banner = root.closest<HTMLElement>('[data-funnel-banner]');
    if (!banner) return;
    const observer = new ResizeObserver(() => setFlow(measureFlow(banner)));
    observer.observe(banner);
    onCleanup(() => observer.disconnect());
  });
  createEffect(
    on([flow, () => props.run], ([measured, run]) => {
      cancel();
      if (!measured || !run) return;
      const frames = leadFrames([
        ...root.querySelectorAll<SVGPathElement>('[data-flow-path]'),
      ]);
      const leads = [...root.querySelectorAll<HTMLElement>('[data-flow-lead]')];
      animations = leads.map((lead, index) =>
        lead.animate(frames, {
          duration: FLOW_MS,
          iterations: Number.POSITIVE_INFINITY,
          delay: -(FLOW_MS / leads.length) * index,
        })
      );
      setPaused(animations, props.paused);
    })
  );
  createEffect(
    on(
      () => props.paused,
      (paused) => setPaused(animations, paused),
      { defer: true }
    )
  );
  onCleanup(cancel);
  return (
    <div ref={root} class={styles.flow}>
      <Show when={flow()}>
        {(arc) => (
          <>
            <svg
              class={styles.flowSvg}
              width={arc().width}
              height={arc().height}
              viewBox={`0 0 ${arc().width} ${arc().height}`}
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0" stop-color="#19c2ff" stop-opacity="0.1" />
                  <stop offset="0.5" stop-color="#a8ecff" stop-opacity="0.85" />
                  <stop offset="1" stop-color="#19c2ff" stop-opacity="0.1" />
                </linearGradient>
              </defs>
              <For each={arc().paths}>
                {(d, index) => (
                  <g class={styles.flowSegment} data-part={index() + 1}>
                    <path d={d} class={styles.flowGlow} />
                    <path
                      d={d}
                      class={styles.flowLine}
                      stroke={`url(#${id})`}
                    />
                    <path d={d} class={styles.flowDash} data-flow-path="" />
                  </g>
                )}
              </For>
            </svg>
            <For each={[0, 1, 2, 3]}>
              {(lead) => <span class={styles.flowLead} data-flow-lead={lead} />}
            </For>
          </>
        )}
      </Show>
    </div>
  );
}

// ---------- the glass funnel ----------

/** The face light of each stage: the last one, in the neck, is dimmer. */
const GLASS_LIGHT = [
  { edge: TONES.cyan, face: TONES.cyanLight },
  { edge: TONES.cyan, face: TONES.cyan },
  { edge: TONES.cyanDim, face: TONES.cyan },
] as const;

function GlassFunnel() {
  const id = createUniqueId();
  return (
    <div class={styles.funnel}>
      <For each={FUNNEL_GLASS}>
        {(stage, index) => (
          <div
            class={styles.stage}
            style={{ '--d': `${260 + index() * 140}ms`, '--i': index() }}
          >
            <div class={styles.pop}>
              <svg
                viewBox="0 0 200 150"
                class={styles.stageSvg}
                aria-hidden="true"
              >
                <defs>
                  <linearGradient
                    id={`${id}-b${index()}`}
                    x1="0"
                    y1="0"
                    x2="1"
                    y2="0"
                  >
                    <stop offset="0" stop-color={TONES.ink} />
                    <stop
                      offset="0.22"
                      stop-color={GLASS_LIGHT[index()]?.edge}
                    />
                    <stop offset="0.34" stop-color={TONES.highlight} />
                    <stop
                      offset="0.42"
                      stop-color={GLASS_LIGHT[index()]?.face}
                    />
                    <stop offset="0.78" stop-color={TONES.cyanShade} />
                    <stop offset="1" stop-color={TONES.inkDeep} />
                  </linearGradient>
                  <radialGradient
                    id={`${id}-o${index()}`}
                    cx="0.5"
                    cy="0.3"
                    r="0.7"
                  >
                    <stop offset="0" stop-color={TONES.inkDeep} />
                    <stop offset="1" stop-color={TONES.mouth} />
                  </radialGradient>
                </defs>
                <path d={glassBody(stage)} fill={`url(#${id}-b${index()})`} />
                <ellipse
                  cx={100}
                  cy={stage.top}
                  rx={stage.rt}
                  ry={glassDepth(stage.rt)}
                  fill={`url(#${id}-o${index()})`}
                  stroke="#a8ecff"
                  stroke-opacity="0.85"
                  stroke-width="1.2"
                />
              </svg>
              <span
                class={styles.rim}
                style={{
                  '--rx': `${stage.rt * 2}px`,
                  '--ry': `${Math.max(8, stage.rt * 0.34)}px`,
                  '--ry-top': `${stage.top}px`,
                }}
              />
            </div>
            <span
              class={styles.stagePill}
              style={{
                '--y': `${(stage.top + stage.bottom) / 2}px`,
                '--tick': `${108 - (stage.rt + stage.rb) / 2}px`,
              }}
            >
              <span class={styles.pop}>
                <span class={styles.stageTick} />
                <span class={styles.stageBody}>
                  <span class={styles.chipLabel}>
                    {t(`explore.funnel_${stage.metric}`)}
                  </span>
                  <Metric
                    metric={stage.metric}
                    class={`${styles.chipValue} ${styles.num}`}
                  />
                  <Show when={stage.metric === 'sales'}>
                    <Arrow up />
                  </Show>
                </span>
              </span>
            </span>
          </div>
        )}
      </For>
      <div class={styles.leads}>
        <For each={FALLING_LEADS}>
          {(lead) => (
            <span
              class={styles.lead}
              style={{ '--x0': `${lead.x}px`, '--ld': `${lead.delay}s` }}
            />
          )}
        </For>
      </div>
    </div>
  );
}

/** A counter's starting value; {@link createLiveNumbers} takes it over once live. */
function Metric(props: { metric: FunnelMetric; class: string }) {
  return (
    <span class={props.class} data-fx-num={props.metric}>
      {formatMetric(props.metric, METRIC_START[props.metric])}
    </span>
  );
}

// ---------- the revenue chart ----------

const CHART_SAMPLES = 80;

/** The marker's and its label's way along the curve, at the chart's present size. */
function chartFrames(
  plot: DOMRect,
  labelHeight: number,
  line: SVGPathElement
): { marker: Keyframe[]; label: Keyframe[] } {
  const length = line.getTotalLength();
  const marker: Keyframe[] = [];
  const label: Keyframe[] = [];
  for (let i = 0; i <= CHART_SAMPLES; i++) {
    const at = i / CHART_SAMPLES;
    const point = line.getPointAtLength(length * at);
    const x = (point.x * plot.width) / 300;
    const y = (point.y * plot.height) / 100;
    marker.push({
      offset: at * 0.88,
      transform: `translate3d(${x}px, ${y}px, 0)`,
      opacity: 1,
    });
    // The badge tucks below the marker as it nears the top edge.
    const above = -labelHeight - 12;
    const turn = plot.height < 150 ? (40 - y) / 28 : (150 - y) / 80;
    const flip = Math.max(0, Math.min(1, turn));
    label.push({
      offset: at * 0.88,
      transform: `translate(${8 - point.x / 30}px, ${above + (12 - above) * flip}px) translateX(-${point.x / 3}%)`,
    });
  }
  // It holds the finish, fades out, then starts again.
  const end = marker.at(-1);
  marker.push({ ...end, offset: 0.95 }, { ...end, offset: 1, opacity: 0 });
  label.push({ ...label.at(-1), offset: 1 });
  return { marker, label };
}

function RevenueChart(props: { run: boolean; paused: boolean }) {
  const id = createUniqueId();
  let plot!: HTMLDivElement;
  let line!: SVGPathElement;
  let marker!: HTMLDivElement;
  let label!: HTMLDivElement;
  let animations: Animation[] = [];
  const cancel = () => {
    for (const animation of animations) animation.cancel();
    animations = [];
  };
  createEffect(
    on(
      () => props.run,
      (run) => {
        cancel();
        if (!run) return;
        const paint = () => {
          const time = animations[0]?.currentTime;
          cancel();
          const frames = chartFrames(
            plot.getBoundingClientRect(),
            label.offsetHeight,
            line
          );
          const timing: KeyframeAnimationOptions = {
            duration: CHART_CYCLE_MS,
            iterations: Number.POSITIVE_INFINITY,
            delay: 500,
            fill: 'backwards',
          };
          animations = [
            marker.animate(frames.marker, timing),
            label.animate(frames.label, timing),
          ];
          if (time != null)
            for (const animation of animations) animation.currentTime = time;
          setPaused(animations, props.paused);
        };
        const observer = new ResizeObserver(paint);
        observer.observe(plot);
        onCleanup(() => observer.disconnect());
      }
    )
  );
  createEffect(
    on(
      () => props.paused,
      (paused) => setPaused(animations, paused),
      { defer: true }
    )
  );
  onCleanup(cancel);
  return (
    <div class={styles.chart} ref={plot}>
      <span class={styles.roas} data-parallax="" data-depth="0.9">
        <span class={styles.pop} style={{ '--d': '1500ms' }}>
          <span class={styles.roasBody}>
            <span class={styles.chipLabel}>{t('explore.funnel_roas')}</span>
            <span class={styles.roasValue}>4.2x</span>
          </span>
        </span>
      </span>
      <div class={styles.wipe}>
        <div class={styles.wipeInner}>
          <div class={styles.bars}>
            <For each={SPEND}>
              {(value, index) => (
                <span
                  class={styles.bar}
                  style={{
                    '--h': `${value}%`,
                    '--bd': `${400 + index() * 40}ms`,
                  }}
                />
              )}
            </For>
          </div>
          <svg
            viewBox="0 0 300 100"
            preserveAspectRatio="none"
            class={styles.chartSvg}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={`${id}-a`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#3fd0ff" stop-opacity="0.19" />
                <stop offset="0.6" stop-color="#19c2ff" stop-opacity="0.12" />
                <stop offset="1" stop-color="#19c2ff" stop-opacity="0" />
              </linearGradient>
              <linearGradient id={`${id}-l`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stop-color="#8fe0ff" />
                <stop offset="0.7" stop-color="#bdf1ff" />
                <stop offset="1" stop-color="#ffffff" />
              </linearGradient>
            </defs>
            <For each={[82, 88, 94]}>
              {(y) => (
                <line x1="0" x2="300" y1={y} y2={y} class={styles.gridLine} />
              )}
            </For>
            <path d={REVENUE_AREA} fill={`url(#${id}-a)`} />
            <path d={REVENUE_LINE} class={styles.lineGlow} />
            <path
              ref={line}
              d={REVENUE_LINE}
              class={styles.line}
              stroke={`url(#${id}-l)`}
            />
          </svg>
        </div>
      </div>
      <div class={styles.tracker} ref={marker}>
        <span class={styles.endDot}>
          <span class={styles.endPulse} />
          <span class={styles.ghost} data-fx-ghost="" />
        </span>
        <div class={styles.counter} ref={label}>
          <span class={styles.counterLabel}>{t('explore.funnel_revenue')}</span>
          <span class={styles.counterValue}>
            <Metric metric="revenue" class={styles.num ?? ''} />
            <span class={styles.counterDelta}>
              <Arrow up />
              38%
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------- the result toasts ----------

const EVENT_ICONS = [
  { kind: 'sale', icon: CurrencyIcon },
  { kind: 'call', icon: CalendarCheckIcon },
  { kind: 'lead', icon: UserIcon },
  { kind: 'payment', icon: CreditCardIcon },
  { kind: 'checkout', icon: CartIcon },
  { kind: 'demo', icon: CalendarCheckIcon },
] as const;

function Toasts() {
  return (
    <div class={styles.toasts}>
      <For each={FUNNEL_EVENTS.slice(0, 3)}>
        {(event, slot) => (
          <div
            class={styles.toast}
            data-fx-toast={slot()}
            data-kind={event.kind}
            data-state="hidden"
          >
            <span class={styles.toastAvatar}>
              <For each={EVENT_ICONS}>
                {(entry) => <entry.icon data-icon={entry.kind} />}
              </For>
            </span>
            <span class={styles.toastText}>
              <span class={styles.toastTitle} data-fx-toast-title="">
                {t(`explore.funnelEvent_${event.kind}`)}
              </span>
              <span class={styles.toastSub}>
                {t('explore.funnelEvent_now')}
              </span>
            </span>
            <span class={styles.toastPrice} data-fx-toast-price="">
              {event.amount ? formatGain(event.amount) : ''}
            </span>
          </div>
        )}
      </For>
    </div>
  );
}

/**
 * The band's live numbers while it is on screen: a steady drift on every
 * counter, a flicker every second or so, and a toast every few seconds that
 * lands on its counter. Values change several times a second, so they are
 * written to the DOM, not through signals.
 */
function createLiveNumbers(
  root: () => HTMLElement,
  run: () => boolean,
  paused: () => boolean
) {
  const counters: Partial<Record<FunnelMetric, RollingNumber>> = {};
  let toastCount = 0;

  const bump = (metric: FunnelMetric, add: number) => {
    const counter = counters[metric];
    counter?.set(counter.value + add);
    return counter;
  };
  const mountCounters = () => {
    for (const host of root().querySelectorAll<HTMLElement>('[data-fx-num]')) {
      const metric = host.dataset.fxNum as FunnelMetric;
      counters[metric] ??= mountRollingNumber(
        host,
        METRIC_START[metric],
        (value) => formatMetric(metric, value),
        {
          slot: styles.slot ?? '',
          strip: styles.strip ?? '',
          sep: styles.sep ?? '',
          flash: styles.flash ?? '',
        }
      );
    }
  };
  const land = (amount: number | undefined) => {
    if (!amount) {
      bump('leads', 1)?.flash();
      return;
    }
    bump('sales', 1)?.flash();
    bump('revenue', amount)?.flash();
    const ghost = root().querySelector<HTMLElement>('[data-fx-ghost]');
    if (!ghost) return;
    ghost.textContent = formatGain(amount);
    ghost.animate(
      [
        { opacity: 0, transform: 'translate3d(-50%, 4px, 0) scale(0.9)' },
        {
          opacity: 1,
          transform: 'translate3d(-50%, -10px, 0) scale(1)',
          offset: 0.25,
        },
        { opacity: 0, transform: 'translate3d(-50%, -30px, 0) scale(1)' },
      ],
      { duration: 1400, easing: 'cubic-bezier(.32,.72,0,1)' }
    );
  };

  createEffect(
    on([run, paused], ([running, held]) => {
      if (!running || held) return;
      mountCounters();
      const toasts = [
        ...root().querySelectorAll<HTMLElement>('[data-fx-toast]'),
      ];
      let frame = 0;
      let landing = 0;
      const showToast = () => {
        const step = toastCount++;
        const event = FUNNEL_EVENTS[step % FUNNEL_EVENTS.length];
        const slot = (back: number) =>
          toasts[(step + toasts.length - back) % toasts.length];
        const incoming = slot(0);
        if (!event || !incoming) return;
        incoming.dataset.state = 'reset';
        incoming.dataset.kind = event.kind;
        const title = incoming.querySelector('[data-fx-toast-title]');
        if (title) title.textContent = t(`explore.funnelEvent_${event.kind}`);
        const price = incoming.querySelector('[data-fx-toast-price]');
        if (price)
          price.textContent = event.amount ? formatGain(event.amount) : '';
        // One painted frame at the reset position, then the entrance.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            incoming.dataset.state = 'in';
            const previous = slot(1);
            const oldest = slot(2);
            if (step > 0 && previous) previous.dataset.state = 'back';
            if (step > 1 && oldest) oldest.dataset.state = 'out';
          });
        });
        landing = window.setTimeout(() => land(event.amount), TOAST_LANDS_MS);
      };
      const timers = METRIC_TICKS.map(({ metric, every, add }) =>
        window.setInterval(() => bump(metric, add()), every)
      );
      timers.push(
        window.setInterval(() => {
          const pool = [counters.revenue, counters.clicks, counters.leads];
          pool[Math.floor(Math.random() * pool.length)]?.scramble();
        }, SCRAMBLE_MS),
        window.setInterval(showToast, TOAST_MS)
      );
      const first = window.setTimeout(showToast, toastCount === 0 ? 1600 : 400);
      onCleanup(() => {
        for (const timer of timers) window.clearInterval(timer);
        window.clearTimeout(first);
        window.clearTimeout(landing);
        cancelAnimationFrame(frame);
      });
    })
  );
  onCleanup(() => {
    for (const counter of Object.values(counters)) counter.destroy();
  });
}
