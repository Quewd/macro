import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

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

/** The reference desktop app's red light centre, from the replica spec. */
const SPEC_CENTRE = { x: 26.6, y: 19.7 };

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
    // The controls row is 40px tall from the window top, so it centres 20px
    // down; the red light centres at the same height.
    const centre = redLightCentre(configuredPosition(CONFIGS[0]!));
    expect(centre.y).toBe(40 / 2);
  });
});
