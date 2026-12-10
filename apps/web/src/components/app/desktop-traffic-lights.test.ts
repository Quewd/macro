import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TITLE_BAR_HEIGHT, TRAFFIC_LIGHTS_INSET } from './title-bar-layout';

/**
 * Where the red light's centre lands for a `trafficLightPosition`, following
 * tauri-runtime-cef's `inset_traffic_lights` (platform/macos/window.rs): the
 * title bar container becomes `button height + y` tall from the window top,
 * the close button keeps its AppKit offset from the container's bottom, and
 * its left edge moves to `x`. AppKit's close button is 14 x 16 pt and sits
 * 6 pt above the bottom of its title bar container.
 */
const CLOSE_BUTTON = { width: 14, height: 16, bottomOffset: 6 };

function redLightCentre(position: { x: number; y: number }) {
  const container = CLOSE_BUTTON.height + position.y;
  const top = container - CLOSE_BUTTON.bottomOffset - CLOSE_BUTTON.height;
  return {
    x: position.x + CLOSE_BUTTON.width / 2,
    y: top + CLOSE_BUTTON.height / 2,
  };
}

/**
 * The reference desktop app's red light centre, measured on its window
 * (08_DOCS/proof/quewd-v2/titlebar/eric-refs): 23pt in, centred on its 44pt
 * title row.
 */
const SPEC_CENTRE = { x: 23, y: 22 };

/** macOS 26 draws the three buttons 23pt apart. */
const BUTTON_PITCH = 23;

const CONFIGS = [
  'tauri/desktop-cef/tauri.conf.json',
  'tauri/src-tauri/tauri.conf.json',
  'tauri/src-tauri/tauri.macos.conf.json',
];

function configuredPosition(file: string) {
  const config = JSON.parse(
    readFileSync(resolve(__dirname, '../../..', file), 'utf8')
  );
  return config.app.windows[0].trafficLightPosition as {
    x: number;
    y: number;
  };
}

describe('macOS traffic lights', () => {
  it.each(CONFIGS)('%s puts the red light where the spec does', (file) => {
    const centre = redLightCentre(configuredPosition(file));
    expect(Math.abs(centre.x - SPEC_CENTRE.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(centre.y - SPEC_CENTRE.y)).toBeLessThanOrEqual(0.5);
  });

  it('lines the title-bar controls up with the lights', () => {
    // The title row is 44px tall from the window top, so it centres 22px
    // down; the red light centres at the same height.
    const centre = redLightCentre(configuredPosition(CONFIGS[0]!));
    expect(centre.y).toBe(TITLE_BAR_HEIGHT / 2);
  });

  it('keeps all three lights inside the room kept for them', () => {
    const { x } = configuredPosition(CONFIGS[0]!);
    const greenRight = x + 2 * BUTTON_PITCH + CLOSE_BUTTON.width;
    expect(greenRight).toBeLessThanOrEqual(TRAFFIC_LIGHTS_INSET);
  });
});
