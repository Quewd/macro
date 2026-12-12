import {
  ONBOARDING_HIDDEN_TOOLS,
  ONBOARDING_PRIORITY_TOOLS,
} from '../core/tools';

const priority = new Map<string, number>(
  ONBOARDING_PRIORITY_TOOLS.map(([slug], index) => [slug, index])
);

/** Keep the rest in directory order, with one card per provider on every page. */
export function orderOnboardingTools<T extends { slug: string }>(
  tools: readonly T[]
): T[] {
  const seen = new Set<string>();
  return tools
    .filter((tool) => {
      if (ONBOARDING_HIDDEN_TOOLS.has(tool.slug) || seen.has(tool.slug))
        return false;
      seen.add(tool.slug);
      return true;
    })
    .sort(
      (a, b) =>
        (priority.get(a.slug) ?? Number.MAX_SAFE_INTEGER) -
        (priority.get(b.slug) ?? Number.MAX_SAFE_INTEGER)
    );
}

/** What this deployment can connect at all (`GET /connectors/availability`). */
/** What the deployment can connect: see `ServerAvailability`. */
export type ToolAvailability = {
  apps: boolean;
  github: boolean;
  directApps: readonly string[];
};

/**
 * Whether a tile is offered. GitHub follows the account link, every other
 * tile the hosted catalog. A tool the deployment cannot connect is "coming
 * soon", never a tile that fails on click; so is every tool while that can't
 * be read.
 */
export type ToolOffer = 'checking' | 'offered' | 'comingSoon';

export function onboardingToolOffer(
  slug: string,
  availability:
    | { t: 'loading' }
    | { t: 'error' }
    | { t: 'ready'; value: ToolAvailability }
): ToolOffer {
  if (availability.t === 'loading') return 'checking';
  if (availability.t === 'error') return 'comingSoon';
  const { apps, github, directApps } = availability.value;
  const can = slug === 'github' ? github : apps || directApps.includes(slug);
  return can ? 'offered' : 'comingSoon';
}
