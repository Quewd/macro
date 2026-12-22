import type { IQCharacter } from '@app/features/q-assistant/iq/look';
import { iqCharacterOf } from '@app/features/q-assistant/iq/look-store';
import { useUserId } from '@core/context/user';
import PlanetIcon from '@phosphor/planet.svg';
import PlanetFillIcon from '@phosphor-fill/planet-fill.svg';
import { cn } from '@ui/utils/classname';
import { type JSX, type ParentProps, Show, splitProps } from 'solid-js';

/**
 * The Quewd icon family, from quewd.com's video review pages
 * (`packages/ui/components/navigation-icons.tsx` and `action-icons.ts`).
 * Destinations are rounded filled silhouettes; controls are 2px outlines.
 * Change a shell icon here and nowhere else.
 */
type IconProps = JSX.SvgSVGAttributes<SVGSVGElement>;

function Filled(props: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="none"
      aria-hidden="true"
      {...props}
    />
  );
}

function Outlined(props: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      {...props}
    />
  );
}

export const QuewdHomeIcon = (props: IconProps) => (
  <Filled {...props}>
    <path d="M12.4919 1.79131C12.1691 1.70937 11.8309 1.70937 11.508 1.79131C11.1337 1.88631 10.813 2.11797 10.5574 2.30261L10.4865 2.35369L1.91784 8.48811C1.46877 8.8096 1.36536 9.43427 1.68685 9.88333C2.00834 10.3324 2.633 10.4358 3.08207 10.1143L3.99997 9.45718L3.99997 15.2413C3.99995 16.0463 3.99994 16.7106 4.04416 17.2518C4.09009 17.8139 4.18865 18.3306 4.43594 18.816C4.81944 19.5686 5.43136 20.1805 6.18401 20.564C6.66934 20.8113 7.18604 20.9099 7.74814 20.9558C8.28933 21 8.95368 21 9.75864 21H14.2413C15.0463 21 15.7106 21 16.2518 20.9558C16.8139 20.9099 17.3306 20.8113 17.8159 20.564C18.5686 20.1805 19.1805 19.5686 19.564 18.816C19.8113 18.3306 19.9098 17.8139 19.9558 17.2518C20 16.7106 20 16.0463 20 15.2413V9.45718L20.9179 10.1143C21.3669 10.4358 21.9916 10.3324 22.3131 9.88333C22.6346 9.43427 22.5312 8.8096 22.0821 8.48811L13.5135 2.35369L13.4425 2.30261C13.187 2.11797 12.8663 1.88631 12.4919 1.79131Z" />
  </Filled>
);

export const QuewdQuewIcon = (props: IconProps) => (
  <Filled {...props}>
    <path d="m11.1 2.7-9 4.5a.9.9 0 0 0 0 1.6l9 4.5a2 2 0 0 0 1.8 0l9-4.5a.9.9 0 0 0 0-1.6l-9-4.5a2 2 0 0 0-1.8 0Zm-8.6 9a1 1 0 0 0-.9 1.8l9.5 4.7a2 2 0 0 0 1.8 0l9.5-4.7a1 1 0 0 0-.9-1.8L12 16.4Zm0 4.5a1 1 0 0 0-.9 1.8l9.5 4.7a2 2 0 0 0 1.8 0l9.5-4.7a1 1 0 0 0-.9-1.8L12 20.9Z" />
  </Filled>
);

/**
 * Explore while selected: Phosphor's Planet (MIT), fill weight, in the rail's
 * selected blue like every other destination (Eric).
 */
export const QuewdExploreIcon = (props: IconProps) => (
  <PlanetFillIcon aria-hidden="true" {...props} />
);

export const QuewdMessagesIcon = (props: IconProps) => (
  <Filled {...props}>
    <path
      fill-rule="evenodd"
      d="M12 2.5a9.5 9.5 0 0 0-8.4 13.93l-1.18 3.91a.95.95 0 0 0 1.18 1.18l4.04-1.22A9.5 9.5 0 1 0 12 2.5Zm-4 8.15a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7Zm4 0a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7Zm4 0a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7Z"
    />
  </Filled>
);

/** Assets (the Library). */
export const QuewdAssetsIcon = (props: IconProps) => (
  <Filled {...props}>
    <path d="M2 6a3 3 0 0 1 3-3h3.8a2.5 2.5 0 0 1 1.8.7L13 6h6a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3Z" />
  </Filled>
);

export const QuewdNotificationsIcon = (props: IconProps) => (
  <Filled {...props}>
    <path d="M12 2a1.5 1.5 0 0 1 1.5 1.5v.3A6.1 6.1 0 0 1 18 9.7v3.2c0 1.4.6 2.4 1.4 3.5.7.9.1 2.1-1 2.1H5.6c-1.1 0-1.7-1.2-1-2.1C5.4 15.3 6 14.3 6 12.9V9.7a6.1 6.1 0 0 1 4.5-5.9v-.3A1.5 1.5 0 0 1 12 2Zm-2.6 18h5.2a2.7 2.7 0 0 1-5.2 0Z" />
  </Filled>
);

export const QuewdBackIcon = (props: IconProps) => (
  <Outlined {...props}>
    <path d="m15 18-6-6 6-6" />
  </Outlined>
);

export const QuewdForwardIcon = (props: IconProps) => (
  <Outlined {...props}>
    <path d="m9 18 6-6-6-6" />
  </Outlined>
);

/** The navigation panel's open and close control. */
export const QuewdPanelIcon = (props: IconProps) => (
  <Outlined {...props}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M9 4v16" />
  </Outlined>
);

/** The right-hand panel's toggle: the navigation glyph, mirrored. */
export const QuewdRightPanelIcon = (props: IconProps) => (
  <Outlined {...props}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M15 4v16" />
  </Outlined>
);

export const QuewdSearchIcon = (props: IconProps) => (
  <Outlined {...props}>
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </Outlined>
);

export const QuewdFilterIcon = (props: IconProps) => (
  <Outlined {...props}>
    <path d="M10 20a1 1 0 0 0 .55.9l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .52-1.34L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.74 1.67l7.22 7.99A2 2 0 0 1 10 14Z" />
  </Outlined>
);

/* Outlines of the destinations: a rail or dock button shows its outline,
   and the filled silhouette above while it is the current page. */

export const QuewdHomeOutlineIcon = (props: IconProps) => (
  <Outlined {...props}>
    <path d="M3 10 12 3l9 7" />
    <path d="M5 8.5V18a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V8.5" />
  </Outlined>
);

export const QuewdQuewOutlineIcon = (props: IconProps) => (
  <Outlined {...props}>
    <path d="m12 3 9 4.5-9 4.5-9-4.5Z" />
    <path d="m3 12 9 4.5 9-4.5" />
    <path d="m3 16.5 9 4.5 9-4.5" />
  </Outlined>
);

/**
 * Explore at rest: a pure white planet (Eric), regular weight. The theme has
 * no white token (`--color-*: initial`), so the colour is named.
 */
export const QuewdExploreOutlineIcon = (props: IconProps) => (
  <PlanetIcon
    aria-hidden="true"
    {...props}
    class={cn(props.class, 'text-[white]')}
  />
);

export const QuewdMessagesOutlineIcon = (props: IconProps) => (
  <Outlined {...props}>
    <path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.5-1.2A9 9 0 1 0 12 3Z" />
  </Outlined>
);

export const QuewdAssetsOutlineIcon = (props: IconProps) => (
  <Outlined {...props}>
    <path d="M3 7a3 3 0 0 1 3-3h3l2.5 2.5H18a3 3 0 0 1 3 3V17a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z" />
  </Outlined>
);

export const QuewdNotificationsOutlineIcon = (props: IconProps) => (
  <Outlined {...props}>
    <path d="M6 9.5a6 6 0 0 1 12 0V13l1.8 3H4.2L6 13Z" />
    <path d="M10 19.5a2 2 0 0 0 4 0" />
  </Outlined>
);

/** The Quewd swirl mark, in the current color; the Tasks destination. */
export const QuewdSwirlIcon = (props: IconProps) => (
  <Filled viewBox="46 50 174 174" {...props}>
    <path d="M182.681 55.794Q182.844 55.997 183.655 56.967Q187.539 61.614 189.261 64.043Q192.55 68.686 195.282 73.732Q197.956 78.667 200.047 83.957Q202.093 89.129 203.521 94.574Q204.92 99.909 205.675 105.422Q206.415 110.812 206.506 116.324Q206.593 121.727 206.029 127.141Q205.476 132.448 204.278 137.705Q203.103 142.858 201.306 147.873Q199.548 152.778 197.181 157.505Q194.87 162.118 191.989 166.473Q189.165 170.738 185.823 174.665Q182.559 178.5 178.806 181.966Q175.134 185.355 171.042 188.307Q167.039 191.194 162.674 193.604Q158.413 195.957 153.837 197.807Q149.364 199.613 144.661 200.881Q140.067 202.121 135.297 202.806Q130.658 203.473 125.889 203.579Q121.242 203.682 116.562 203.218Q111.991 202.765 107.462 201.753Q103.046 200.769 98.718 199.235Q94.501 197.741 90.449 195.726Q86.489 193.755 82.761 191.3Q79.12 188.901 75.752 186.044Q72.466 183.256 69.512 180.057Q66.635 176.945 64.118 173.454Q61.671 170.06 59.623 166.338Q57.631 162.723 56.07 158.833Q54.555 155.058 53.491 151.067Q52.455 147.17 51.895 143.14Q51.349 139.223 51.282 135.209Q51.219 131.286 51.635 127.361Q52.038 123.543 52.921 119.734Q53.769 116.061 55.091 112.434Q56.375 108.913 58.097 105.542Q59.769 102.268 61.862 99.174Q63.889 96.174 66.312 93.399Q68.651 90.716 71.352 88.297Q73.969 85.952 76.897 83.917Q79.735 81.943 82.844 80.31Q85.847 78.729 89.082 77.509Q92.203 76.331 95.513 75.531Q98.706 74.76 102.035 74.382Q105.256 74.016 108.542 74.054Q111.735 74.091 114.934 74.53Q118.014 74.95 121.089 75.769Q124.065 76.564 126.958 77.739Q129.745 78.869 132.432 80.377Q135.028 81.834 137.452 83.631Q139.79 85.361 141.932 87.414Q143.994 89.389 145.822 91.648Q147.597 93.843 149.096 96.275Q150.548 98.63 151.701 101.183Q152.816 103.648 153.619 106.279Q154.392 108.817 154.842 111.479Q155.277 114.066 155.374 116.717Q155.468 119.284 155.224 121.869Q154.99 124.352 154.419 126.846Q154.093 128.266 153.37 130.467L153.318 130.622L122.682 121.378Q122.774 121.074 122.966 120.49Q123.14 119.959 123.212 119.723L123.225 119.712Q123.328 119.26 123.366 118.859Q123.413 118.361 123.396 117.889Q123.375 117.318 123.29 116.813Q123.183 116.179 123.011 115.617Q122.81 114.956 122.539 114.357Q122.231 113.675 121.856 113.067Q121.429 112.374 120.95 111.782Q120.394 111.095 119.792 110.518Q119.118 109.872 118.398 109.339Q117.599 108.747 116.776 108.285Q115.847 107.764 114.918 107.387Q113.877 106.964 112.853 106.691Q111.708 106.386 110.582 106.232Q109.367 106.066 108.176 106.052Q106.884 106.037 105.645 106.178Q104.29 106.332 103.029 106.637Q101.647 106.97 100.374 107.451Q98.994 107.971 97.73 108.636Q96.378 109.347 95.159 110.195Q93.851 111.103 92.704 112.131Q91.472 113.235 90.42 114.441Q89.296 115.729 88.368 117.102Q87.375 118.57 86.595 120.098Q85.765 121.723 85.157 123.388Q84.507 125.173 84.095 126.956Q83.655 128.854 83.457 130.735Q83.246 132.721 83.278 134.675Q83.312 136.738 83.591 138.736Q83.882 140.833 84.413 142.827Q84.976 144.942 85.768 146.915Q86.602 148.993 87.655 150.906Q88.766 152.924 90.076 154.74Q91.455 156.653 93.018 158.345Q94.653 160.114 96.456 161.644Q98.344 163.246 100.359 164.574Q102.477 165.968 104.693 167.072Q107.012 168.225 109.408 169.073Q111.905 169.958 114.438 170.523Q117.075 171.112 119.72 171.374Q122.471 171.647 125.179 171.587Q128.014 171.524 130.749 171.13Q133.602 170.721 136.331 169.985Q139.171 169.219 141.845 168.139Q144.632 167.012 147.208 165.59Q149.884 164.113 152.32 162.355Q154.85 160.53 157.094 158.46Q159.434 156.298 161.453 153.925Q163.547 151.466 165.301 148.815Q167.121 146.065 168.569 143.175Q170.074 140.17 171.182 137.079Q172.331 133.871 173.077 130.599Q173.848 127.218 174.201 123.825Q174.566 120.322 174.51 116.85Q174.451 113.261 173.971 109.766Q173.477 106.162 172.567 102.692Q171.627 99.108 170.289 95.723Q168.904 92.221 167.14 88.966Q165.326 85.614 163.151 82.545Q162.168 81.157 159.102 77.49Q158.084 76.271 157.719 75.816Z" />
  </Filled>
);

/**
 * iQ's no-fill icons, one per character (the Orb: its glass ring with plasma
 * arcs branching out from the core), in the helmet's old white-outline
 * style: a stroke in the current color with a few solid details, drawn to
 * read at 16px. They go in front of the iQ wordmark.
 */
export const IQOrbOutlineIcon = (props: IconProps) => (
  <svg
    viewBox="0 0 96 96"
    fill="none"
    aria-hidden="true"
    data-iq-icon="orb"
    {...props}
  >
    <circle cx="48" cy="48" r="38" stroke="currentColor" stroke-width="7" />
    <path
      d="M45.4 38.3 47.4 28.5 37.4 23.9 40.2 14.9M56.2 42.3 61 33.4 71.6 36.4 75.3 27.7M56.7 53 62.2 61.4 72.5 57.5 76.9 65.9M45.4 57.7 47.4 67.5 37.4 72.1 40.2 81.1M38 48.9 28.7 45.2 22.4 54.3 14 50"
      stroke="currentColor"
      stroke-width="4.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <circle cx="48" cy="48" r="9" fill="currentColor" />
  </svg>
);

/** The Floater: its round body, the visor with its one eye, the thruster. */
export const IQFloaterOutlineIcon = (props: IconProps) => (
  <svg
    viewBox="0 0 96 96"
    fill="none"
    aria-hidden="true"
    data-iq-icon="floater"
    {...props}
  >
    <ellipse
      cx="48"
      cy="42"
      rx="40"
      ry="30"
      stroke="currentColor"
      stroke-width="7"
    />
    <path
      fill="currentColor"
      fill-rule="evenodd"
      d="M28 36h40a8.5 8.5 0 0 1 0 17H28a8.5 8.5 0 0 1 0-17Zm38 8.5a5 5 0 1 0-10 0 5 5 0 1 0 10 0Z"
    />
    <rect x="36" y="80" width="24" height="8" rx="4" fill="currentColor" />
  </svg>
);

/** Whose iQ to draw; nobody signed in (or no user context) draws the default. */
function currentUserId(): () => string | undefined {
  try {
    const userId = useUserId();
    return () => userId() ?? undefined;
  } catch {
    return () => undefined;
  }
}

/** One character's outline icon. */
export const IQCharacterOutlineIcon = (
  props: IconProps & { character: IQCharacter }
) => {
  const [local, rest] = splitProps(props, ['character']);
  return (
    <Show
      when={local.character === 'floater'}
      fallback={<IQOrbOutlineIcon {...rest} />}
    >
      <IQFloaterOutlineIcon {...rest} />
    </Show>
  );
};

/** iQ's icon: the character the signed-in person picked, as an outline. */
export const IQOutlineIcon = (props: IconProps) => {
  const userId = currentUserId();
  return (
    <IQCharacterOutlineIcon {...props} character={iqCharacterOf(userId())} />
  );
};

/** A panel row's name: bold, but softer than the white wordmark in a header. */
export const QuewdRowName = (props: ParentProps) => (
  <span class="truncate text-[15px] font-semibold tracking-[-0.007em] text-ink/85">
    {props.children}
  </span>
);

/**
 * A white wordmark in the face of quewd.com's `Logo` (bold, -1.5px tracking at
 * 28px): "iQ" names the assistant; "quewd." (the word then its dot) the task
 * list. Size it with a text size on `class`.
 */
export const QuewdWordmark = (props: {
  word: 'iQ' | 'quewd';
  class?: string;
}) => {
  const text = () => (props.word === 'quewd' ? 'quewd.' : 'iQ');
  return (
    <span
      role="img"
      aria-label={text()}
      data-quewd-wordmark={props.word}
      class={cn(
        'inline-flex shrink-0 items-baseline font-bold leading-none tracking-[-0.054em] whitespace-nowrap text-ink',
        props.class
      )}
    >
      <span aria-hidden="true">{text()}</span>
    </span>
  );
};
