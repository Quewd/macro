import { describe, expect, it } from 'vitest';
import { STUDIO_LEGACY_TOOL_ROUTE_ID, studioRedirectFor } from './route';
import {
  isToolReady,
  LEGACY_STUDIO_PATH_NAMES,
  LEGACY_STUDIO_PATHS,
  STUDIO_GROUPS,
  STUDIO_TOOL_IDS,
  STUDIO_TOOLS,
  studioTool,
  toolsInGroup,
} from './tools';

describe('Studio catalog', () => {
  it('lists every tool once, each in a hub group', () => {
    expect(STUDIO_TOOLS.map((tool) => tool.id)).toEqual([...STUDIO_TOOL_IDS]);
    const grouped = STUDIO_GROUPS.flatMap((group) => toolsInGroup(group));
    expect(grouped).toHaveLength(STUDIO_TOOLS.length);
  });

  it('runs only Image on this server, with Nano Banana', () => {
    const ready = STUDIO_TOOLS.filter(isToolReady).map((tool) => tool.id);
    expect(ready).toEqual(['image']);
    expect(studioTool('image').models.map((model) => model.label)).toEqual([
      'Nano Banana',
    ]);
  });
});

describe('old tool addresses', () => {
  it('send each old address to its Studio tool', () => {
    for (const legacy of LEGACY_STUDIO_PATH_NAMES) {
      expect(
        studioRedirectFor(STUDIO_LEGACY_TOOL_ROUTE_ID, { legacyTool: legacy })
      ).toBe(`/studio/${LEGACY_STUDIO_PATHS[legacy]}`);
    }
    expect(
      studioRedirectFor(STUDIO_LEGACY_TOOL_ROUTE_ID, { legacyTool: 'motion' })
    ).toBe('/studio/dejavu');
    expect(
      studioRedirectFor(STUDIO_LEGACY_TOOL_ROUTE_ID, {
        legacyTool: 'character',
      })
    ).toBe('/studio/variant');
  });

  it('leave other routes and unknown names alone', () => {
    expect(studioRedirectFor('view-orders', { legacyTool: 'image' })).toBe(
      undefined
    );
    expect(
      studioRedirectFor(STUDIO_LEGACY_TOOL_ROUTE_ID, { legacyTool: 'toString' })
    ).toBe(undefined);
    expect(studioRedirectFor(undefined, {})).toBe(undefined);
  });
});
