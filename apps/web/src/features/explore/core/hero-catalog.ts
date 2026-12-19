import { isNativeStore } from '@core/mobile/isNativeStore';
/**
 * The Explore hero's categories and their stage clips. A clip is one of the
 * portfolio's 4K videos (`slug`), or, for the AI presets the portfolio has no
 * piece for, a full-quality file in `public/explore/hero/` (`video`).
 * `prompt` fills the composer when the category is picked.
 */
export type HeroClip =
  | { slug: string; title: string }
  | { video: string; poster: string; title: string };

export interface HeroCategory {
  name: string;
  prompt: string;
  clips: readonly HeroClip[];
}

export const HERO_CATEGORIES: readonly HeroCategory[] = [
  {
    name: 'UGC ad',
    prompt: 'A 30s UGC ad for my brand',
    clips: [
      { slug: 'cherish-ugc-ad-purse', title: 'Cherish · UGC' },
      { slug: 'sitetobuy-sitetobuy-ad-10-vertical', title: 'SiteToBuy · Ad' },
      {
        slug: 'portfolio-vocuno-hook-1-all-engines-vertical',
        title: 'Vocuno · Hook',
      },
      {
        slug: 'betterbuzz-betterbuzz-pouches-vertical',
        title: 'BetterBuzz · Pouches',
      },
      {
        slug: 'allo-finance-allo-finance-app-launch-vertical-4k',
        title: 'Allo Finance · App launch',
      },
      { slug: 'sitetobuy-sitetobuy-ad-03-vertical', title: 'SiteToBuy · UGC' },
      {
        slug: 'portfolio-kira-showcase-vertical-4k-final',
        title: 'Kira · Showcase',
      },
    ],
  },
  {
    name: 'VSL',
    prompt: 'A VSL that sells my offer in 90 seconds',
    clips: [
      {
        slug: 'shipforce-shipforce-script-2-hook-1-savings-walkthrough-vertical-4k',
        title: 'Shipforce · Savings walkthrough',
      },
      {
        slug: 'portfolio-life-saver-pool-fence-2026-10-19-v5a1',
        title: 'Pool Fence · Hook',
      },
      {
        slug: 'portfolio-shipforce-november-2026-direct-offer-1-vertical',
        title: 'Shipforce · Direct offer',
      },
      {
        slug: 'sbi-benefits-sbi-benefits-medicare-branded-vertical',
        title: 'SBI Benefits · Medicare',
      },
      {
        slug: 'oracle-medicare-oracle-medicare-deidentified-vertical',
        title: 'Oracle Medicare',
      },
      {
        slug: 'barfit-barfit-law-license-vertical',
        title: 'BarFit · Law license',
      },
    ],
  },
  {
    name: 'Spokesperson',
    prompt: 'A spokesperson video for my homepage',
    clips: [
      {
        slug: 'apw-services-apw-services-apw-testimonial-vertical',
        title: 'APW Services · Testimonial',
      },
      {
        slug: 'allo-finance-allo-finance-app-launch-vertical-4k',
        title: 'Allo Finance · App launch',
      },
      { slug: 'mod-mod-training-vertical', title: 'MOD · Training' },
      {
        slug: 'portfolio-kira-out-of-office-vertical-4k-final',
        title: 'Kira · Out of office',
      },
      {
        slug: 'portfolio-shipforce-november-2026-direct-offer-3-vertical',
        title: 'Shipforce · Direct offer',
      },
      {
        slug: 'portfolio-life-saver-pool-fence-2026-10-19-v5a3',
        title: 'Pool Fence · Hook',
      },
    ],
  },
  {
    name: 'Shorts',
    prompt: 'Turn my podcast into 10 shorts',
    clips: [
      {
        slug: 'dct-distro-dct-distro-music-distribution-promo-vertical-4k',
        title: 'DCT Distro · Promo',
      },
      {
        slug: 'portfolio-vocuno-hook-1-all-engines-vertical',
        title: 'Vocuno · Hook',
      },
      {
        slug: 'enhancv-enhancv-ten-minute-resume-vertical-4k',
        title: 'ENHANCV · Ten minute resume',
      },
      {
        slug: 'portfolio-kira-live-demo-vertical-4k-final',
        title: 'Kira · Live demo',
      },
      { slug: 'mod-mod-shift-work-vertical', title: 'MOD · Shift work' },
      {
        slug: 'portfolio-shipforce-november-2026-ad-1-vertical',
        title: 'Shipforce · Ad',
      },
      {
        slug: 'betterbuzz-betterbuzz-pouches-vertical',
        title: 'BetterBuzz · Pouches',
      },
      {
        slug: 'portfolio-life-saver-pool-fence-2026-10-19-v5a2',
        title: 'Pool Fence · Hook',
      },
    ],
  },
  {
    name: 'Product ad',
    prompt: 'A product ad from one photo',
    clips: [
      {
        slug: 'cottonking-cottonking-oxford-shirt-vertical',
        title: 'CottonKing · Oxford shirt',
      },
      {
        slug: 'betterbuzz-betterbuzz-pouches-vertical',
        title: 'BetterBuzz · Pouches',
      },
      { slug: 'cherish-ugc-ad-purse', title: 'Cherish · Purse' },
      {
        slug: 'portfolio-life-saver-pool-fence-2026-10-19-v5a4',
        title: 'Pool Fence · Hook',
      },
      {
        slug: 'dct-distro-dct-distro-music-distribution-promo-vertical-4k',
        title: 'DCT Distro · Promo',
      },
      {
        slug: 'portfolio-kira-showcase-vertical-4k-final',
        title: 'Kira · Showcase',
      },
    ],
  },
  {
    name: 'Motion swap',
    prompt: 'Put me in this scene',
    clips: [
      {
        video: 'avian-stunt-swap.mp4',
        poster: 'avian-stunt-swap.webp',
        title: 'Avian stunt swap',
      },
      {
        video: 'black-trench.mp4',
        poster: 'black-trench.webp',
        title: 'Black trench',
      },
      {
        video: 'coin-slide-magic.mp4',
        poster: 'coin-slide-magic.webp',
        title: 'Coin slide magic',
      },
      {
        video: 'desert-truck-jump.mp4',
        poster: 'desert-truck-jump.webp',
        title: 'Desert truck jump',
      },
      {
        video: 'elevator-romance.mp4',
        poster: 'elevator-romance.webp',
        title: 'Elevator romance',
      },
    ],
  },
  {
    name: 'Mini drama',
    prompt: 'A 60s mini drama about my product',
    clips: [
      {
        video: 'caught-stealing.mp4',
        poster: 'caught-stealing.webp',
        title: 'Caught stealing',
      },
      { video: 'frizzilla.mp4', poster: 'frizzilla.webp', title: 'Frizzilla' },
      {
        video: 'lasagna-heist.mp4',
        poster: 'lasagna-heist.webp',
        title: 'Lasagna heist',
      },
      {
        video: 'me-or-the-cat.mp4',
        poster: 'me-or-the-cat.webp',
        title: 'Me or the cat',
      },
      {
        video: 'monster-within.mp4',
        poster: 'monster-within.webp',
        title: 'Monster within',
      },
      {
        video: 'stakeout-romance.mp4',
        poster: 'stakeout-romance.webp',
        title: 'Stakeout romance',
      },
      {
        video: 'toast-of-the-night.mp4',
        poster: 'toast-of-the-night.webp',
        title: 'Toast of the night',
      },
      { video: 'underdog.mp4', poster: 'underdog.webp', title: 'Underdog' },
    ],
  },
  {
    name: 'Client work',
    prompt: 'Something like this for my brand',
    clips: [
      {
        slug: 'portfolio-vocuno-hook-1-all-engines-vertical',
        title: 'Vocuno · Hook',
      },
      {
        slug: 'portfolio-shipforce-november-2026-ad-10-vertical',
        title: 'Shipforce · Ad',
      },
      { slug: 'mod-mod-shift-work-vertical', title: 'MOD · Shift work' },
      {
        slug: 'barfit-barfit-law-license-vertical',
        title: 'BarFit · Law license',
      },
      {
        slug: 'sbi-benefits-sbi-benefits-medicare-branded-vertical',
        title: 'SBI Benefits · Medicare',
      },
      {
        slug: 'cottonking-cottonking-oxford-shirt-vertical',
        title: 'CottonKing · Oxford shirt',
      },
    ],
  },
];

/** The stage shows at least this many cards, filled from the next categories. */
export const STAGE_CARD_COUNT = 11;

/** One key per video: two categories may share one. */
export const clipKey = (clip: HeroClip) =>
  'slug' in clip ? clip.slug : clip.video;

/** The picked category's clips, then the next categories' 4K clips, without repeats. */
export function stageClips(
  categories: readonly HeroCategory[],
  picked: number
): HeroClip[] {
  const clips = [...(categories[picked]?.clips ?? [])];
  for (
    let step = 1;
    clips.length < STAGE_CARD_COUNT && step < categories.length;
    step++
  ) {
    for (const clip of categories[(picked + step) % categories.length].clips) {
      if (clips.length >= STAGE_CARD_COUNT) break;
      const repeated = clips.some((c) => clipKey(c) === clipKey(clip));
      if ('slug' in clip && !repeated) clips.push(clip);
    }
  }
  return clips;
}

/** Where a card sits on the stage, `offset` cards from the front (negative = left). */
export function cardPose(offset: number, spinning: boolean) {
  const distance = Math.abs(offset);
  const side = offset < 0 ? -1 : 1;
  const x = distance <= 1 ? offset * 330 : side * (330 + (distance - 1) * 250);
  return {
    x,
    z: -distance * 170,
    rotateY: distance ? -side * Math.min(distance, 4) * 14 : 0,
    scale: distance === 0 && !spinning ? 1.14 : 1,
    opacity:
      distance > 4 ? 0 : distance === 4 ? 0.45 : distance === 3 ? 0.8 : 1,
    brightness: distance ? 1 - distance * 0.18 : 1,
    blur: false,
    zIndex: 10 - distance,
    hidden: distance > 4,
  };
}

/**
 * The title a clip shows. The store apps show the kind of video ("UGC", "Ad")
 * and leave out the client's name.
 */
export function clipTitle(clip: { title: string }): string {
  if (!isNativeStore()) return clip.title;
  return clip.title.split(' · ').at(-1) ?? clip.title;
}

/** The signed offset of card `index` from the front card `front`, wrapping round the ring. */
export function ringOffset(
  index: number,
  front: number,
  count: number
): number {
  let offset = index - front;
  if (offset > count / 2) offset -= count;
  if (offset < -count / 2) offset += count;
  return offset;
}
