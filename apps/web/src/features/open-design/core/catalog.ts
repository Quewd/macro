import type { TranslationKey } from '@app/lib/i18n';

/**
 * What AI Design offers: Open Design's templates and design systems by id and
 * label. Small on purpose (the create menu loads it at startup); the text
 * lives in `design-text.ts`, loaded when a conversation starts.
 */

/** An i18n key under `create.` for the label people see. */
export type DesignLabelKey = Extract<
  TranslationKey,
  `create.aiDesign${string}`
>;

export type DesignOption = {
  id: string;
  /** English name used in the agent's instructions. */
  label: string;
  labelKey: DesignLabelKey;
};

export const DESIGN_KINDS: readonly DesignOption[] = [
  {
    id: 'web-prototype',
    label: 'Web prototype',
    labelKey: 'create.aiDesignKindWebPrototype',
  },
  {
    id: 'saas-landing',
    label: 'Landing page',
    labelKey: 'create.aiDesignKindLanding',
  },
  {
    id: 'dashboard',
    label: 'Dashboard',
    labelKey: 'create.aiDesignKindDashboard',
  },
  {
    id: 'simple-deck',
    label: 'Slide deck',
    labelKey: 'create.aiDesignKindDeck',
  },
  {
    id: 'mobile-app',
    label: 'Mobile app',
    labelKey: 'create.aiDesignKindMobileApp',
  },
  {
    id: 'image-poster',
    label: 'Poster',
    labelKey: 'create.aiDesignKindPoster',
  },
];

export const DESIGN_SYSTEMS: readonly DesignOption[] = [
  { id: 'quewd', label: 'Quewd', labelKey: 'create.aiDesignSystemQuewd' },
  { id: 'minimal', label: 'Minimal', labelKey: 'create.aiDesignSystemMinimal' },
  {
    id: 'warm-editorial',
    label: 'Warm editorial',
    labelKey: 'create.aiDesignSystemWarmEditorial',
  },
  { id: 'default', label: 'Neutral', labelKey: 'create.aiDesignSystemNeutral' },
];

export const DEFAULT_DESIGN_KIND = 'web-prototype';
export const DEFAULT_DESIGN_SYSTEM = 'quewd';

/** What an AI Design request asks for: one template and one design system. */
export type DesignSelection = { kind: string; system: string };

function pick(options: readonly DesignOption[], id: string, fallback: string) {
  return (
    options.find((option) => option.id === id) ??
    options.find((option) => option.id === fallback) ??
    options[0]
  );
}

export function designKind(id: string): DesignOption {
  return pick(DESIGN_KINDS, id, DEFAULT_DESIGN_KIND);
}

export function designSystem(id: string): DesignOption {
  return pick(DESIGN_SYSTEMS, id, DEFAULT_DESIGN_SYSTEM);
}

/**
 * The design request a composer route carries (`designKind`, `designSystem`
 * params), with unknown ids replaced by the defaults. Absent when the route
 * is a plain agent composer.
 */
export function parseDesignSelection(
  params: Record<string, unknown> | undefined
): DesignSelection | undefined {
  if (!params) return undefined;
  const { designKind: kind, designSystem: system } = params;
  if (typeof kind !== 'string' && typeof system !== 'string') return undefined;
  return {
    kind: designKind(typeof kind === 'string' ? kind : DEFAULT_DESIGN_KIND).id,
    system: designSystem(
      typeof system === 'string' ? system : DEFAULT_DESIGN_SYSTEM
    ).id,
  };
}

/** A selection read back from a history entry's saved state. */
export function parseRecordedDesign(
  value: unknown
): DesignSelection | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const kind: unknown = Reflect.get(value, 'kind');
  const system: unknown = Reflect.get(value, 'system');
  if (typeof kind !== 'string' || typeof system !== 'string') return undefined;
  return parseDesignSelection({ designKind: kind, designSystem: system });
}

/**
 * The design request the composer holds after a composer request arrives.
 * A new request decides it from its route params (a plain request has none,
 * so it ends any unsent design). Returning to an entry already seen keeps
 * what that entry recorded: after its design conversation was sent that is
 * nothing, so Back never re-arms a design for the next plain chat.
 */
export function designForComposerRequest(input: {
  fresh: boolean;
  params: Record<string, unknown> | undefined;
  recorded: unknown;
}): DesignSelection | undefined {
  return input.fresh
    ? parseDesignSelection(input.params)
    : parseRecordedDesign(input.recorded);
}
