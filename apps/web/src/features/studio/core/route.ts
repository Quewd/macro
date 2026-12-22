import {
  LEGACY_STUDIO_PATHS,
  type LegacyStudioPath,
  legacyStudioPath,
} from './tools';

/** The route id of an old tool address; middleware sends it to Studio. */
export const STUDIO_LEGACY_TOOL_ROUTE_ID = 'studio-legacy-tool';

function isLegacyStudioPath(value: unknown): value is LegacyStudioPath {
  return typeof value === 'string' && Object.hasOwn(LEGACY_STUDIO_PATHS, value);
}

/** Where an old tool address goes now, or nothing for another route. */
export function studioRedirectFor(
  routeId: string | undefined,
  params: Readonly<Record<string, unknown>>
): string | undefined {
  if (routeId !== STUDIO_LEGACY_TOOL_ROUTE_ID) return;
  if (!isLegacyStudioPath(params.legacyTool)) return;
  return legacyStudioPath(params.legacyTool);
}
