/**
 * The Open Design templates, design systems and craft rules Quewd ships, as
 * text. Copied unchanged from Open Design (Apache-2.0, see ../vendor/NOTICE)
 * except the Quewd design system, which is ours.
 */
import craftAntiSlop from '../vendor/craft/anti-ai-slop.md?raw';
import craftColor from '../vendor/craft/color.md?raw';
import craftTypography from '../vendor/craft/typography.md?raw';
import systemDefault from '../vendor/design-systems/default/DESIGN.md?raw';
import systemMinimal from '../vendor/design-systems/minimal/DESIGN.md?raw';
import systemQuewd from '../vendor/design-systems/quewd/DESIGN.md?raw';
import systemWarmEditorial from '../vendor/design-systems/warm-editorial/DESIGN.md?raw';
import dashboardSkill from '../vendor/templates/dashboard/SKILL.md?raw';
import imagePosterSkill from '../vendor/templates/image-poster/SKILL.md?raw';
import mobileAppSeed from '../vendor/templates/mobile-app/assets/template.html?raw';
import mobileAppChecklist from '../vendor/templates/mobile-app/references/checklist.md?raw';
import mobileAppLayouts from '../vendor/templates/mobile-app/references/layouts.md?raw';
import mobileAppSkill from '../vendor/templates/mobile-app/SKILL.md?raw';
import saasLandingSkill from '../vendor/templates/saas-landing/SKILL.md?raw';
import simpleDeckSeed from '../vendor/templates/simple-deck/assets/template.html?raw';
import simpleDeckChecklist from '../vendor/templates/simple-deck/references/checklist.md?raw';
import simpleDeckLayouts from '../vendor/templates/simple-deck/references/layouts.md?raw';
import simpleDeckSkill from '../vendor/templates/simple-deck/SKILL.md?raw';
import webPrototypeSeed from '../vendor/templates/web-prototype/assets/template.html?raw';
import webPrototypeChecklist from '../vendor/templates/web-prototype/references/checklist.md?raw';
import webPrototypeLayouts from '../vendor/templates/web-prototype/references/layouts.md?raw';
import webPrototypeSkill from '../vendor/templates/web-prototype/SKILL.md?raw';

/** A file a template's SKILL.md tells the agent to read, under that path. */
export type DesignSeedFile = { path: string; text: string };

export type DesignKind = {
  id: string;
  label: string;
  skill: string;
  seeds: readonly DesignSeedFile[];
};

export type DesignSystem = { id: string; label: string; body: string };

export const DESIGN_KINDS: readonly DesignKind[] = [
  {
    id: 'web-prototype',
    label: 'Web prototype',
    skill: webPrototypeSkill,
    seeds: [
      { path: 'assets/template.html', text: webPrototypeSeed },
      { path: 'references/layouts.md', text: webPrototypeLayouts },
      { path: 'references/checklist.md', text: webPrototypeChecklist },
    ],
  },
  {
    id: 'saas-landing',
    label: 'Landing page',
    skill: saasLandingSkill,
    seeds: [],
  },
  { id: 'dashboard', label: 'Dashboard', skill: dashboardSkill, seeds: [] },
  {
    id: 'simple-deck',
    label: 'Slide deck',
    skill: simpleDeckSkill,
    seeds: [
      { path: 'assets/template.html', text: simpleDeckSeed },
      { path: 'references/layouts.md', text: simpleDeckLayouts },
      { path: 'references/checklist.md', text: simpleDeckChecklist },
    ],
  },
  {
    id: 'mobile-app',
    label: 'Mobile app',
    skill: mobileAppSkill,
    seeds: [
      { path: 'assets/template.html', text: mobileAppSeed },
      { path: 'references/layouts.md', text: mobileAppLayouts },
      { path: 'references/checklist.md', text: mobileAppChecklist },
    ],
  },
  { id: 'image-poster', label: 'Poster', skill: imagePosterSkill, seeds: [] },
];

export const DESIGN_SYSTEMS: readonly DesignSystem[] = [
  { id: 'quewd', label: 'Quewd', body: systemQuewd },
  { id: 'minimal', label: 'Minimal', body: systemMinimal },
  { id: 'warm-editorial', label: 'Warm editorial', body: systemWarmEditorial },
  { id: 'default', label: 'Neutral', body: systemDefault },
];

export const CRAFT_RULES: readonly DesignSeedFile[] = [
  { path: 'craft/anti-ai-slop.md', text: craftAntiSlop },
  { path: 'craft/typography.md', text: craftTypography },
  { path: 'craft/color.md', text: craftColor },
];

export const DEFAULT_DESIGN_KIND = 'web-prototype';
export const DEFAULT_DESIGN_SYSTEM = 'quewd';

/** What an AI Design request asks for: one template and one design system. */
export type DesignSelection = { kind: string; system: string };

export function designKind(id: string): DesignKind {
  return (
    DESIGN_KINDS.find((kind) => kind.id === id) ??
    DESIGN_KINDS.find((kind) => kind.id === DEFAULT_DESIGN_KIND) ??
    DESIGN_KINDS[0]
  );
}

export function designSystem(id: string): DesignSystem {
  return (
    DESIGN_SYSTEMS.find((system) => system.id === id) ??
    DESIGN_SYSTEMS.find((system) => system.id === DEFAULT_DESIGN_SYSTEM) ??
    DESIGN_SYSTEMS[0]
  );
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

export function designSelectionLabel(selection: DesignSelection): string {
  return `${designKind(selection.kind).label} · ${designSystem(selection.system).label}`;
}
