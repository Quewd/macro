import type { JSX } from 'solid-js';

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

export const QuewdExploreIcon = (props: IconProps) => (
  <Filled {...props}>
    <rect x="3" y="3" width="8" height="8" rx="2.5" />
    <rect x="13" y="3" width="8" height="8" rx="2.5" />
    <rect x="3" y="13" width="8" height="8" rx="2.5" />
    <rect x="13" y="13" width="8" height="8" rx="2.5" />
  </Filled>
);

/** Chat and Messages: the filled bubble with cut-out typing dots. */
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

export const QuewdExploreOutlineIcon = (props: IconProps) => (
  <Outlined {...props}>
    <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
  </Outlined>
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
