import { createSignal } from 'solid-js';

/**
 * The macOS window's one title row, as in Codex: the traffic lights, then the
 * navigation toggle, Back, Forward and New, then the page's title, all
 * centred on one 44px row that the rail and navigation start below.
 */
export const TITLE_BAR_HEIGHT = 44;

/**
 * Room kept for the traffic lights from the window's left edge. With
 * `trafficLightPosition` x 16 the green light ends about 76px in.
 */
export const TRAFFIC_LIGHTS_INSET = 78;

/** Space between the lights' room and the first control. */
const AFTER_LIGHTS = 12;

/** Where the controls start when full screen hides the lights. */
const WITHOUT_LIGHTS = 12;

/** Space between the last control and the page's title. */
export const BEFORE_TITLE = 16;

/** Where the first title-bar control starts, from the window's left edge. */
export function titleBarControlsStart(lightsShown: boolean): number {
  return lightsShown ? TRAFFIC_LIGHTS_INSET + AFTER_LIGHTS : WITHOUT_LIGHTS;
}

/**
 * The left padding a title row needs so its content starts past the
 * controls, or undefined when its own padding already clears them (or there
 * are no controls: the web and phone apps).
 */
export function titleRowPadding(args: {
  rowLeft: number;
  controlsEnd: number;
  ownPadding: number;
}): number | undefined {
  if (args.controlsEnd <= 0) return undefined;
  const needed = args.controlsEnd + BEFORE_TITLE - args.rowLeft;
  return needed > args.ownPadding ? needed : undefined;
}

const [controlsEnd, setControlsEnd] = createSignal(0);

/** Where the title bar's controls end, from the window's left edge; 0 when none. */
export const titleBarControlsEnd = controlsEnd;

/** Set by the title bar as its controls move (full screen, navigation toggle). */
export const setTitleBarControlsEnd = setControlsEnd;
