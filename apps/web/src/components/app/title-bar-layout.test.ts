import { describe, expect, it } from 'vitest';
import {
  BEFORE_TITLE,
  TRAFFIC_LIGHTS_INSET,
  titleBarControlsStart,
  titleRowPadding,
} from './title-bar-layout';

describe('the desktop title row', () => {
  it('starts the controls past the traffic lights', () => {
    expect(titleBarControlsStart(true)).toBeGreaterThan(TRAFFIC_LIGHTS_INSET);
  });

  it('moves the controls to the edge in full screen, where the lights hide', () => {
    expect(titleBarControlsStart(false)).toBeLessThan(TRAFFIC_LIGHTS_INSET);
  });

  it('pads a title row that starts under the controls', () => {
    // A view with no navigation: its row starts at the rail's edge (56px).
    expect(
      titleRowPadding({ rowLeft: 56, controlsEnd: 205, ownPadding: 12 })
    ).toBe(205 + BEFORE_TITLE - 56);
  });

  it('pads a row at the window edge (full screen, no rail) as well', () => {
    expect(
      titleRowPadding({ rowLeft: 0, controlsEnd: 128, ownPadding: 12 })
    ).toBe(128 + BEFORE_TITLE);
  });

  it('leaves a row that already starts past the controls alone', () => {
    // Open navigation: the row starts at the navigation's edge.
    expect(
      titleRowPadding({ rowLeft: 337, controlsEnd: 205, ownPadding: 12 })
    ).toBeUndefined();
  });

  it('leaves rows alone where there are no window controls (web, phone)', () => {
    expect(
      titleRowPadding({ rowLeft: 0, controlsEnd: 0, ownPadding: 12 })
    ).toBeUndefined();
  });
});
