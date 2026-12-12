/**
 * The Explore hero's categories and their stage clips: Eric's design (artifact
 * "Quewd · desktop explore"), with the design's own clips served from
 * `public/explore/hero/`. `prompt` fills the composer when the category is picked.
 */
export interface HeroClip {
  video: string;
  poster: string | null;
  title: string;
}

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
      {
        video: 'a5549d463ed6f0ec07cb1ac45bf1255b.mp4',
        poster: '884f1ab2b722466e016a86e26f27289a.jpg',
        title: 'Cherish · UGC',
      },
      {
        video: '6990444e004f56aefbd48005e7641980.mp4',
        poster: '77df61c06334a6c1d90088161dcaaab8.jpg',
        title: 'UGC presenter',
      },
      {
        video: 'd0388acdbf612a17714e58626d8938e3.mp4',
        poster: '276ccd5dd3c4936d4c6f374973645e44.jpg',
        title: 'Vocuno · Hook',
      },
      {
        video: 'e110e13c29f24006586b25d84c49e141.mp4',
        poster: null,
        title: 'Unboxing',
      },
      {
        video: '0a8362059194a8d06a50369ce560da5a.mp4',
        poster: '005daee954bcee48828021db87e20192.jpg',
        title: 'Allo · Spokesperson',
      },
      {
        video: '04b1981dc41e7e88b4918e75751ab8b3.mp4',
        poster: null,
        title: 'Character swap',
      },
      {
        video: '0e6d2858caab07a0ea8fcba89afd7d3a.mp4',
        poster: null,
        title: 'Client ad',
      },
    ],
  },
  {
    name: 'VSL',
    prompt: 'A VSL that sells my offer in 90 seconds',
    clips: [
      {
        video: '7026e937a53d50f8a63f17856855ad7b.mp4',
        poster: '087cbc17981539eb07952fef1def10f9.jpg',
        title: 'Cherish · VSL',
      },
      {
        video: '593b5b1b3b464ac06a337147a8cf3448.mp4',
        poster: '03c8dde412e8aa1f9ee8bcd33dd3f855.jpg',
        title: 'Allo Finance · App launch',
      },
      {
        video: '33cd27975f214f8b14969fd6285ae00b.mp4',
        poster: '9683e0403247599fd28759f1e20b17de.jpg',
        title: 'Live edit',
      },
      {
        video: 'e239d6132cd3e91726bdcf8f302231cd.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: '87de42275015b15f99797ed8e03d6246.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: '8f937f20fac58b7846afd1249b759bc8.mp4',
        poster: null,
        title: 'Client ad',
      },
    ],
  },
  {
    name: 'Spokesperson',
    prompt: 'A spokesperson video for my homepage',
    clips: [
      {
        video: '5b6e33c47db2712e587faefc188b86ab.mp4',
        poster: '32d90ef64173bb150cb86ccd6db30609.jpg',
        title: 'Product ad',
      },
      {
        video: '157b080262fc3a6c8871330c0439785a.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: '18f3985bc0f0d3c4501775353a321d2d.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: '6e98ea82418a9a5c8a12ebd945233c8e.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: '3c439921e346a7502a8ece7c71bff6c3.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: 'cd0124e8fc682cfc85031d8845a3eb9c.mp4',
        poster: null,
        title: 'Client ad',
      },
    ],
  },
  {
    name: 'Shorts',
    prompt: 'Turn my podcast into 10 shorts',
    clips: [
      {
        video: '5fb1dcf7771d57e473548aa091ad6aa5.mp4',
        poster: '6f8e94df28f550082a93b9a5e33b1dc6.jpg',
        title: 'Clothing',
      },
      {
        video: '4f9415c59889bbdeeeac948c726625ce.mp4',
        poster: 'd6411b2b186d1e1ba6cdc2df0db440eb.jpg',
        title: 'Colosseum',
      },
      {
        video: '19a5153760506c87f659642d2072e976.mp4',
        poster: 'f413f8c3582a5cedd1caf9cf46b9086e.jpg',
        title: 'Confidence',
      },
      {
        video: '7f12fec28dcfc783c7a2e1669787e9cd.mp4',
        poster: '0ce4ebd2d5f857eff789de3d4372eaf5.jpg',
        title: 'Draw',
      },
      {
        video: 'eb680c58f38374d12902fa9a6557dddc.mp4',
        poster: '3c3f11816799f96f99b72027992d77a5.jpg',
        title: 'Dreams',
      },
      {
        video: '2e65c9cacdd78d4735c1e26ade435db5.mp4',
        poster: 'b753594322b8e2362a7194a838e07395.jpg',
        title: 'Film',
      },
      {
        video: 'dce9ce4090ead5485e9126a9223d7f06.mp4',
        poster: 'e49bde559102118020ab3bc96feb7415.jpg',
        title: 'Garden',
      },
      {
        video: '3f9fbc0f3c738e656ed7276ee777400e.mp4',
        poster: 'e4adea42fd917ef25aa3791a69d4e929.jpg',
        title: 'Tattoo',
      },
    ],
  },
  {
    name: 'Product ad',
    prompt: 'A product ad from one photo',
    clips: [
      {
        video: 'f45a68722086825e5b128de92a77355e.mp4',
        poster: '4f4bcf012f7db58bb743fa6154e3358d.jpg',
        title: '100% Chili',
      },
      {
        video: 'b300a861b4644378ffb33f62e9054071.mp4',
        poster: 'ff568e89c96e4be8d62291af322bb7c2.jpg',
        title: 'Ame Kaze',
      },
      {
        video: 'cc9639a2e68abdae9f5daa06631dc2f8.mp4',
        poster: null,
        title: 'Marketplace listing',
      },
      {
        video: '8e495a38d458e6c4b25e9b2a84f36fc2.mp4',
        poster: null,
        title: 'Posters',
      },
      {
        video: '1557dfe22f705e79507c3a77dc2d23de.mp4',
        poster: null,
        title: 'Handbag slide',
      },
      {
        video: '7a518e7800eb36c78a7fa08321799a69.mp4',
        poster: null,
        title: 'Marble selfie glam',
      },
    ],
  },
  {
    name: 'Motion swap',
    prompt: 'Put me in this scene',
    clips: [
      {
        video: 'a719a51e1c4886f3782810afef12c9e7.mp4',
        poster: null,
        title: 'Anime times square',
      },
      {
        video: 'a6e06d9cfa3a93b4b3a32ecbe27d1222.mp4',
        poster: null,
        title: 'Avian stunt swap',
      },
      {
        video: '68eb560685cdc245128f66fc4c23f680.mp4',
        poster: null,
        title: 'Black trench',
      },
      {
        video: '8cb96507746714f0ec73c2015542b0dc.mp4',
        poster: null,
        title: 'Coin slide magic',
      },
      {
        video: '64905dca1ca073ae75e75ebf5ebe9051.mp4',
        poster: null,
        title: 'Convertible drift spin',
      },
      {
        video: 'f44cf912166fa1e7aef99e3ffb63213a.mp4',
        poster: null,
        title: 'Dance duo',
      },
      {
        video: '4b6e36da97808296f1f58ae1970b1a1f.mp4',
        poster: null,
        title: 'Desert truck jump',
      },
      {
        video: '092beef08cbe3897233b018e61183ed7.mp4',
        poster: null,
        title: 'Elevator romance',
      },
    ],
  },
  {
    name: 'Mini drama',
    prompt: 'A 60s mini drama about my product',
    clips: [
      {
        video: 'ed1586198c5482d7c0b4760da32ffe77.mp4',
        poster: null,
        title: 'Caught stealing',
      },
      {
        video: 'b8ae6acbd899fff577623112ceea40a0.mp4',
        poster: null,
        title: 'Frizzilla',
      },
      {
        video: '83d2701546ea3bf6a0b9de7742a11b85.mp4',
        poster: null,
        title: 'Lasagna heist',
      },
      {
        video: '3943d17b06b39f91f4a04b337b3cefe8.mp4',
        poster: null,
        title: 'Me or the cat',
      },
      {
        video: '8c050fb1f2b16cee9083a997b771db31.mp4',
        poster: null,
        title: 'Monster within',
      },
      {
        video: 'ee10fc9038ca5cbb0cd38191757873de.mp4',
        poster: null,
        title: 'Stakeout romance',
      },
      {
        video: 'f475baed0a2c02697bcfc602030ef436.mp4',
        poster: null,
        title: 'Toast of the night',
      },
      {
        video: '88ee43772dcbcdae61d04783b34dcd87.mp4',
        poster: null,
        title: 'Underdog',
      },
    ],
  },
  {
    name: 'Client work',
    prompt: 'Something like this for my brand',
    clips: [
      {
        video: '7f16b83997d5e7edf7505893b0a9c88b.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: 'db93d55460bee5908151882b15d9a90b.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: '489562ee0c673233f102f1860fe924da.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: '6559dbd0207be0e01c8773e0de881a2c.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: 'e2e4695e7b9dd8778877adf63d500c1c.mp4',
        poster: null,
        title: 'Client ad',
      },
      {
        video: '0983c5d24f8fc8d2d3682fbd24eb3594.mp4',
        poster: null,
        title: 'Client ad',
      },
    ],
  },
];

/** The stage shows at least this many cards, filled from the next categories. */
export const STAGE_CARD_COUNT = 11;

/** The picked category's clips first, then the following categories' clips, without repeats. */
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
      if (!clips.includes(clip)) clips.push(clip);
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
    blur: spinning && distance <= 2,
    zIndex: 10 - distance,
    hidden: distance > 4,
  };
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
