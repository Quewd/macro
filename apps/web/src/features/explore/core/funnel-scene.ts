import type { FunnelBrand } from './funnel-brand-marks';

/**
 * The Full Funnel band's fixed scene: where its marks sit, its illustrative
 * numbers and the shapes of its room, funnel and revenue curve. Pure data and
 * functions; the components under `components/funnel/` draw it.
 */

export interface FunnelLogo {
  brand: FunnelBrand;
  /** The slot beside the headline, -1..1 of the spread on either side. */
  k: number;
  top: number;
  size: number;
  /** How far it follows the pointer. */
  depth: number;
}

export const FUNNEL_LOGOS: readonly FunnelLogo[] = [
  { brand: 'meta', k: -1, top: 58, size: 46, depth: 1.6 },
  { brand: 'instagram', k: -0.82, top: 156, size: 38, depth: 0.8 },
  { brand: 'facebook', k: 0.84, top: 52, size: 40, depth: 1.2 },
  { brand: 'tiktok', k: 1.04, top: 140, size: 38, depth: 0.7 },
  { brand: 'youtube', k: 0.8, top: 226, size: 46, depth: 1.8 },
];

/** Revenue over 22 periods (0-100); spend stays flat underneath. */
const REVENUE = [
  6, 8, 7, 10, 9, 12, 11, 14, 16, 15, 19, 18, 23, 22, 28, 34, 33, 42, 50, 58,
  69, 84,
];
export const SPEND: readonly number[] = [
  10, 12, 11, 13, 12, 14, 12, 13, 15, 13, 16, 14, 17, 15, 16, 14, 17, 16, 15,
  17, 16, 18,
];

export type FunnelMetric = 'revenue' | 'clicks' | 'leads' | 'sales';

/** Where the live counters start. */
export const METRIC_START: Record<FunnelMetric, number> = {
  revenue: 48_210,
  clicks: 12_480,
  leads: 1_920,
  sales: 214,
};

export const METRIC_TICKS: readonly {
  metric: FunnelMetric;
  every: number;
  add: () => number;
}[] = [
  {
    metric: 'revenue',
    every: 900,
    add: () => 6 + Math.floor(Math.random() * 42),
  },
  {
    metric: 'clicks',
    every: 650,
    add: () => 1 + Math.floor(Math.random() * 5),
  },
  { metric: 'leads', every: 2400, add: () => 1 },
];

export function formatMetric(metric: FunnelMetric, value: number): string {
  const text = Math.round(value).toLocaleString('en-US');
  return metric === 'revenue' ? `$${text}` : text;
}

export const formatGain = (amount: number) =>
  `+$${amount.toLocaleString('en-US')}`;

export type FunnelEventKind =
  | 'sale'
  | 'call'
  | 'lead'
  | 'payment'
  | 'checkout'
  | 'demo';

/** What a running funnel produces (illustrative); its title is a message under the kind. */
export interface FunnelEvent {
  kind: FunnelEventKind;
  /** A sale's amount; leads, calls and demos have none. */
  amount?: number;
}

export const FUNNEL_EVENTS: readonly FunnelEvent[] = [
  { kind: 'sale', amount: 97 },
  { kind: 'call' },
  { kind: 'lead' },
  { kind: 'payment', amount: 297 },
  { kind: 'checkout', amount: 147 },
  { kind: 'demo' },
  { kind: 'sale', amount: 497 },
  { kind: 'lead' },
  { kind: 'sale', amount: 47 },
  { kind: 'call' },
  { kind: 'sale', amount: 197 },
  { kind: 'lead' },
];

/** The funnel's three glass stages, in its 200 x 150 drawing. */
export const FUNNEL_GLASS = [
  { metric: 'clicks', top: 16, rt: 92, bottom: 50, rb: 66 },
  { metric: 'leads', top: 60, rt: 62, bottom: 92, rb: 40 },
  { metric: 'sales', top: 102, rt: 36, bottom: 136, rb: 13 },
] as const;

export type FunnelGlass = (typeof FUNNEL_GLASS)[number];

export const glassDepth = (radius: number) => Math.max(4, radius * 0.17);

/** One glass stage's body, between its two rims. */
export function glassBody(stage: FunnelGlass): string {
  const cx = 100;
  return `M${cx - stage.rt} ${stage.top} L${cx - stage.rb} ${stage.bottom} A${stage.rb} ${glassDepth(stage.rb)} 0 0 0 ${cx + stage.rb} ${stage.bottom} L${cx + stage.rt} ${stage.top} A${stage.rt} ${glassDepth(stage.rt)} 0 0 1 ${cx - stage.rt} ${stage.top}Z`;
}

/** The leads falling through the funnel: start offset and delay. */
export const FALLING_LEADS: readonly { x: number; delay: number }[] = [
  { x: -64, delay: 0 },
  { x: 38, delay: -0.45 },
  { x: -18, delay: -0.9 },
  { x: 70, delay: -1.35 },
  { x: -44, delay: -1.8 },
  { x: 12, delay: -2.25 },
  { x: 52, delay: -2.7 },
];

type Point = readonly [number, number];

/** A smooth path through the points (Catmull-Rom as cubic Beziers) in a 300 x 100 box. */
function smoothPath(values: readonly number[]): string {
  const points = values.map(
    (value, i): Point => [(i / (values.length - 1)) * 237, 100 - value * 0.24]
  );
  const at = (index: number): Point =>
    points[Math.min(points.length - 1, Math.max(0, index))] ?? [0, 0];
  let d = `M${at(0)[0]} ${at(0)[1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [before, from, to, after] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const numbers = [
      from[0] + (to[0] - before[0]) / 6,
      from[1] + (to[1] - before[1]) / 6,
      to[0] - (after[0] - from[0]) / 6,
      to[1] - (after[1] - from[1]) / 6,
      to[0],
      to[1],
    ];
    d += ` C${numbers.map((n) => n.toFixed(1)).join(' ')}`;
  }
  return d;
}

const CHART_END = { x: 294, y: 8 };
/** The revenue curve, climbing to the top right. */
export const REVENUE_LINE = `${smoothPath(REVENUE)} C258 74 287 72 ${CHART_END.x} ${CHART_END.y}`;
export const REVENUE_AREA = `${REVENUE_LINE} L${CHART_END.x} 100 L0 100Z`;

type Line = readonly [number, number, number, number];

/** The faint room behind the band: a back wall and the lines converging on it. */
export const FUNNEL_ROOM = (() => {
  const width = 1888;
  const height = 575;
  const wall = { x0: 640, x1: 1248, y0: 200, y1: 375 };
  const lines: Line[] = [];
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const x = lerp(wall.x0, wall.x1, t);
    lines.push([lerp(0, width, t), height, x, wall.y1]);
    lines.push([lerp(0, width, t), 0, x, wall.y0]);
  }
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    const y = lerp(wall.y0, wall.y1, t);
    lines.push([0, lerp(0, height, t), wall.x0, y]);
    lines.push([width, lerp(0, height, t), wall.x1, y]);
  }
  // Cross lines, closer together toward the back.
  for (let i = 1; i <= 6; i++) {
    const t = 1 - (i / 7) ** 1.6;
    const x0 = lerp(wall.x0, 0, t);
    const x1 = lerp(wall.x1, width, t);
    const top = lerp(wall.y0, 0, t);
    const bottom = lerp(wall.y1, height, t);
    lines.push([x0, bottom, x1, bottom], [x0, top, x1, top]);
    lines.push([x0, top, x0, bottom], [x1, top, x1, bottom]);
  }
  return { width, height, wall, lines };
})();
