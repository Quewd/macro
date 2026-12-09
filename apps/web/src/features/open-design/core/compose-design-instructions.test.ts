import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DESIGN_KIND,
  DEFAULT_DESIGN_SYSTEM,
  DESIGN_KINDS,
  DESIGN_SYSTEMS,
  designSelectionLabel,
  parseDesignSelection,
} from './catalog';
import {
  composeDesignInstructions,
  withDesignInstructions,
} from './compose-design-instructions';

describe('composeDesignInstructions', () => {
  it('carries the chosen Open Design template, its seed files and the design system', () => {
    const text = composeDesignInstructions({
      kind: 'web-prototype',
      system: 'quewd',
    });
    // The template's own SKILL.md body.
    expect(text).toContain('# Web Prototype Skill');
    // Its seed files, labelled with the paths the SKILL.md names.
    expect(text).toContain('assets/template.html');
    expect(text).toContain('references/layouts.md');
    expect(text).toContain('references/checklist.md');
    // The design system is authoritative.
    expect(text).toContain('# Design System: Quewd');
    expect(text).toContain('#19C2FF');
    // Universal craft rules.
    expect(text.toLowerCase()).toContain('slop');
  });

  it('tells the agent to save the HTML as a Quewd file and open it beside the chat', () => {
    const text = composeDesignInstructions({
      kind: 'dashboard',
      system: 'minimal',
    });
    expect(text).toContain('macro.documents.upload');
    expect(text).toContain('macro.ui.open(execution');
    expect(text).toContain('.html');
    expect(text).toContain('# Design System Inspired by Minimal');
  });

  it('keeps the Apache-2.0 attribution in what the agent reads', () => {
    expect(
      composeDesignInstructions({ kind: 'simple-deck', system: 'quewd' })
    ).toContain('Open Design (Apache-2.0)');
  });

  it('builds for every kind and design system', () => {
    for (const kind of DESIGN_KINDS) {
      for (const system of DESIGN_SYSTEMS) {
        const text = composeDesignInstructions({
          kind: kind.id,
          system: system.id,
        });
        expect(text.length).toBeGreaterThan(2000);
        expect(text).toContain(system.label);
      }
    }
  });
});

describe('parseDesignSelection', () => {
  it('reads a selection from route params', () => {
    expect(
      parseDesignSelection({ designKind: 'mobile-app', designSystem: 'minimal' })
    ).toEqual({ kind: 'mobile-app', system: 'minimal' });
  });

  it('falls back to the defaults for an unknown kind or system', () => {
    expect(
      parseDesignSelection({ designKind: 'nope', designSystem: 'nope' })
    ).toEqual({ kind: DEFAULT_DESIGN_KIND, system: DEFAULT_DESIGN_SYSTEM });
  });

  it('is absent when the params carry no design request', () => {
    expect(parseDesignSelection({ draft: 'hi' })).toBeUndefined();
    expect(parseDesignSelection(undefined)).toBeUndefined();
  });

  it('labels a selection for the composer chip', () => {
    expect(designSelectionLabel({ kind: 'web-prototype', system: 'quewd' })).toBe(
      'Web prototype · Quewd'
    );
  });
});

describe('withDesignInstructions (must not break)', () => {
  it('an AI Design start reaches the agent with the design instructions', () => {
    const start = withDesignInstructions(
      { prompt: 'A pricing page for a video studio', botId: 'own-machine' },
      { kind: 'web-prototype', system: 'quewd' }
    );
    expect(start.prompt).toBe('A pricing page for a video studio');
    expect(start.botId).toBe('own-machine');
    expect(start.instructions).toContain('# Web Prototype Skill');
    expect(start.instructions).toContain('macro.documents.upload');
  });

  it('a plain chat start is sent exactly as the composer made it', () => {
    const plain = { prompt: 'hello', botId: 'own-machine' };
    expect(withDesignInstructions(plain, undefined)).toBe(plain);
  });
});
