import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TITLE_BAR_HEIGHT, TRAFFIC_LIGHTS_INSET } from './title-bar-layout';

/**
 * ESTIMATE, from one sample: where the red light's centre lands for a
 * `trafficLightPosition`, read off a screenshot of the real app window
 * (08_DOCS/proof/quewd-v2/titlebar/eric-refs/quewd-now-broken.png, taken
 * with x 20, y 18): its centre was 6.5pt right of x and 2.5pt above y.
 * tauri-runtime-cef's inset moves it 1:1 with both. y is set from this and
 * gets tuned against a measurement of the real window.
 */
const RED_LIGHT = { diameter: 13, fromX: 6.5, fromY: -2.5 };

function redLightCentre(position: { x: number; y: number }) {
  return { x: position.x + RED_LIGHT.fromX, y: position.y + RED_LIGHT.fromY };
}

/**
 * The reference desktop app's red light centre, measured on its window
 * (eric-refs/ref-codex-*.png): 22.5pt in and 22.5pt down, on its 44pt row.
 */
const SPEC_CENTRE = { x: 22.5, y: 22.5 };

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
  it('uses one position in every macOS config', () => {
    const [first, ...rest] = CONFIGS.map(configuredPosition);
    for (const position of rest) expect(position).toEqual(first);
  });

  it.each(CONFIGS)('%s puts the red light near the spec (estimate)', (file) => {
    // Within a point while the offset is an estimate (see RED_LIGHT).
    const centre = redLightCentre(configuredPosition(file));
    expect(Math.abs(centre.x - SPEC_CENTRE.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(centre.y - SPEC_CENTRE.y)).toBeLessThanOrEqual(1);
  });

  it('lines the title-bar controls up with the lights', () => {
    // The title row is 44px tall from the window top, so it centres 22px
    // down; by the estimate the red light centres within half a point.
    const centre = redLightCentre(configuredPosition(CONFIGS[0]!));
    expect(Math.abs(centre.y - TITLE_BAR_HEIGHT / 2)).toBeLessThanOrEqual(0.5);
  });

  it('keeps all three lights inside the room kept for them', () => {
    const { x } = configuredPosition(CONFIGS[0]!);
    const greenRight =
      x + RED_LIGHT.fromX + 2 * BUTTON_PITCH + RED_LIGHT.diameter / 2;
    expect(greenRight).toBeLessThanOrEqual(TRAFFIC_LIGHTS_INSET);
  });
});
