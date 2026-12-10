/**
 * The text of the Open Design templates, design systems and craft rules Quewd
 * ships, copied unchanged from Open Design (Apache-2.0, see ../vendor/NOTICE)
 * except the Quewd design system, which is ours. About 140 KB: loaded only
 * when an AI Design conversation starts (see `loadDesignText`).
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

export type DesignText = {
  kinds: Record<string, { skill: string; seeds: readonly DesignSeedFile[] }>;
  systems: Record<string, string>;
  craft: readonly DesignSeedFile[];
};

export const DESIGN_TEXT: DesignText = {
  kinds: {
    'web-prototype': {
      skill: webPrototypeSkill,
      seeds: [
        { path: 'assets/template.html', text: webPrototypeSeed },
        { path: 'references/layouts.md', text: webPrototypeLayouts },
        { path: 'references/checklist.md', text: webPrototypeChecklist },
      ],
    },
    'saas-landing': { skill: saasLandingSkill, seeds: [] },
    dashboard: { skill: dashboardSkill, seeds: [] },
    'simple-deck': {
      skill: simpleDeckSkill,
      seeds: [
        { path: 'assets/template.html', text: simpleDeckSeed },
        { path: 'references/layouts.md', text: simpleDeckLayouts },
        { path: 'references/checklist.md', text: simpleDeckChecklist },
      ],
    },
    'mobile-app': {
      skill: mobileAppSkill,
      seeds: [
        { path: 'assets/template.html', text: mobileAppSeed },
        { path: 'references/layouts.md', text: mobileAppLayouts },
        { path: 'references/checklist.md', text: mobileAppChecklist },
      ],
    },
    'image-poster': { skill: imagePosterSkill, seeds: [] },
  },
  systems: {
    quewd: systemQuewd,
    minimal: systemMinimal,
    'warm-editorial': systemWarmEditorial,
    default: systemDefault,
  },
  craft: [
    { path: 'craft/anti-ai-slop.md', text: craftAntiSlop },
    { path: 'craft/typography.md', text: craftTypography },
    { path: 'craft/color.md', text: craftColor },
  ],
};
