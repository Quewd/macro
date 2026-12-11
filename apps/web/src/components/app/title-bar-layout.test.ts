import { describe, expect, it } from 'vitest';
import {
  BEFORE_TITLE,
  NAV_EDGE_INSET,
  navControlsOffset,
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

describe('Back, Forward and New follow the navigation edge', () => {
  // Toggle at 90..118; Back, Forward and New are 86px wide, starting at 119.
  const start = 119;
  const width = 86;

  it('end at the open navigation edge line (Codex)', () => {
    const edge = 337;
    const offset = navControlsOffset({ start, width, edge });
    expect(start + offset + width).toBe(edge - NAV_EDGE_INSET);
  });

  it('sit beside the toggle when the navigation is closed', () => {
    // A closed navigation: the edge is the rail's (56px).
    expect(navControlsOffset({ start, width, edge: 56 })).toBe(0);
    expect(navControlsOffset({ start, width, edge: 0 })).toBe(0);
  });

  it('slide with the edge while it opens or closes', () => {
    const offsets = [337, 300, 250, 215, 200].map((edge) =>
      navControlsOffset({ start, width, edge })
    );
    expect(offsets).toEqual([...offsets].sort((a, b) => b - a));
    expect(offsets.at(-1)).toBe(0);
  });
});
