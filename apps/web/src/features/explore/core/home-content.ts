import reviews from './client-reviews.json';

/**
 * The fixed parts of Explore from Eric's design (artifact "Quewd · desktop
 * explore", which is quewd.com's Explore): the Fiverr reviews and their
 * summary, the client logos and the FAQ. Videos come from the live catalog.
 */
export interface ClientReview {
  name: string;
  excerpt: string;
}

export const CLIENT_REVIEWS: readonly ClientReview[] = reviews;

export const REVIEW_SUMMARY = { rating: 4.9, count: 1275 } as const;

/** Two letters for a reviewer's avatar. */
export function reviewInitials(name: string): string {
  return name
    .replace(/[^a-z]/gi, '')
    .slice(0, 2)
    .toUpperCase();
}

export interface ClientLogo {
  name: string;
  file: string;
}

/** Served from `public/explore/home/`. Brand names are not translated. */
export const CLIENT_LOGOS: readonly ClientLogo[] = [
  { name: 'BluMaan', file: 'logo-blumaan.png' },
  { name: 'Tony Robbins', file: 'logo-tony-robbins.svg' },
  { name: 'BlueChew', file: 'logo-bluechew.svg' },
  { name: 'Apple', file: 'logo-apple.svg' },
  { name: 'Coursera', file: 'logo-coursera.svg' },
  { name: 'ElevenLabs', file: 'logo-elevenlabs.svg' },
  { name: 'Robinhood', file: 'logo-robinhood.svg' },
  { name: 'Ampt Fitness', file: 'logo-ampt-fitness.png' },
  { name: 'Nugenix', file: 'logo-nugenix.webp' },
  { name: 'Lovable', file: 'logo-lovable.svg' },
];

/** The FAQ's entries, in order; each is `explore.faq_<key>_q` / `_a`. */
export const FAQ_KEYS = [
  'receive',
  'countdown',
  'license',
  'files',
  'changes',
  'words',
  'production',
  'feedback',
] as const;

/** The video kinds Explore tags, as the design names them. */
export const KIND_TAGS = {
  ad: 'ad',
  ugc: 'ugc',
  vsl: 'vsl',
  demo: 'demo',
  'brand-film': 'brandFilm',
  explainer: 'explainer',
  overview: 'overview',
  testimonial: 'testimonial',
  promo: 'promo',
  'website-film': 'websiteFilm',
  organic: 'organic',
  raw: 'raw',
  product: 'product',
  course: 'course',
} as const;

export type KindTag = (typeof KIND_TAGS)[keyof typeof KIND_TAGS];

/** The tag for a kind, or null when Explore does not tag it. */
export function kindTagOf(kind: string): KindTag | null {
  return Object.hasOwn(KIND_TAGS, kind)
    ? KIND_TAGS[kind as keyof typeof KIND_TAGS]
    : null;
}
