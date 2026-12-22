import { describe, expect, it } from 'vitest';
import { STUDIO_LEGACY_TOOL_ROUTE_ID, studioRedirectFor } from './route';
import {
  isToolReady,
  LEGACY_STUDIO_PATH_NAMES,
  LEGACY_STUDIO_PATHS,
  STUDIO_GROUPS,
  STUDIO_TOOL_IDS,
  STUDIO_TOOLS,
  type StudioTool,
  shownTool,
  studioLanding,
  studioTool,
  toolsInGroup,
  workingTools,
} from './tools';

/** The catalog as if every tool had a model. */
const allWorking: StudioTool[] = STUDIO_TOOLS.map((tool) => ({
  ...tool,
  models: [{ id: 'm', label: 'M' }],
}));
/** The catalog with Image and Video working. */
const twoWorking: StudioTool[] = STUDIO_TOOLS.map((tool) =>
  tool.id === 'video' ? { ...tool, models: [{ id: 'v', label: 'V' }] } : tool
);

describe('Studio catalog', () => {
  it('lists every tool once, each in a hub group', () => {
    expect(STUDIO_TOOLS.map((tool) => tool.id)).toEqual([...STUDIO_TOOL_IDS]);
    const grouped = STUDIO_GROUPS.flatMap((group) =>
      toolsInGroup(group, allWorking)
    );
    expect(grouped).toHaveLength(STUDIO_TOOLS.length);
  });

  it('shows only tools that work: no tool without a model is listed', () => {
    const listed = STUDIO_GROUPS.flatMap((group) => toolsInGroup(group));
    expect(listed.map((tool) => tool.id)).toEqual(
      workingTools().map((tool) => tool.id)
    );
    expect(listed.every(isToolReady)).toBe(true);
  });

  it('opens the one working tool directly, and the hub once a second works', () => {
    expect(studioLanding()).toEqual({ kind: 'tool', tool: 'image' });
    expect(studioLanding(twoWorking)).toEqual({ kind: 'hub' });
    expect(
      STUDIO_GROUPS.flatMap((group) => toolsInGroup(group, twoWorking)).map(
        (tool) => tool.id
      )
    ).toEqual(['image', 'video']);
  });

  it('sends an address for a tool that is not on yet to a working tool', () => {
    expect(shownTool('video')).toBe('image');
    expect(shownTool('image')).toBe('image');
    expect(shownTool('video', twoWorking)).toBe('video');
    expect(
      shownTool(
        'video',
        STUDIO_TOOLS.map((tool) => ({ ...tool, models: [] }))
      )
    ).toBe(undefined);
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
