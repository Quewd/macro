import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DESIGN_KIND,
  DEFAULT_DESIGN_SYSTEM,
  DESIGN_KINDS,
  DESIGN_SYSTEMS,
  designForComposerRequest,
  parseDesignSelection,
} from './catalog';
import {
  composeDesignInstructions,
  loadDesignText,
  withDesignInstructions,
} from './compose-design-instructions';
import { DESIGN_TEXT } from './design-text';

describe('composeDesignInstructions', () => {
  it('carries the chosen Open Design template, its seed files and the design system', () => {
    const text = composeDesignInstructions(
      { kind: 'web-prototype', system: 'quewd' },
      DESIGN_TEXT
    );
    expect(text).toContain('# Web Prototype Skill');
    expect(text).toContain('### File: assets/template.html');
    expect(text).toContain('### File: references/layouts.md');
    expect(text).toContain('### File: references/checklist.md');
    expect(text).toContain('# Design System: Quewd');
    expect(text).toContain('#19C2FF');
    expect(text.toLowerCase()).toContain('slop');
  });

  it('tells the agent to save the HTML as a Quewd file and open it beside the chat', () => {
    const text = composeDesignInstructions(
      { kind: 'dashboard', system: 'minimal' },
      DESIGN_TEXT
    );
    expect(text).toContain('macro.documents.upload');
    expect(text).toContain('macro.ui.open(execution');
    expect(text).toContain('# Design System Inspired by Minimal');
  });

  it('opens with hard rules: Quewd document in a split, no repo writes or pushes, system colours only', () => {
    const quewd = composeDesignInstructions(
      { kind: 'web-prototype', system: 'quewd' },
      DESIGN_TEXT
    );
    const rules = quewd.indexOf('## HARD RULES');
    expect(rules).toBeGreaterThan(-1);
    // Above every other section, so nothing the agent reads first contradicts it.
    expect(rules).toBeLessThan(
      quewd.indexOf('## Delivering the design in Quewd')
    );
    expect(rules).toBeLessThan(quewd.indexOf('## Craft rules'));
    const block = quewd.slice(rules, quewd.indexOf('\n## ', rules + 1));
    expect(block).toContain('override every other instruction');
    expect(block).toContain('CLAUDE.md');
    expect(block).toContain('macro.ui.open');
    expect(block).toContain('Quewd document');
    expect(block).toContain('never run `agent-start`');
    expect(block).toContain('never push');
    expect(block).toContain('blue and white');
    expect(block).toContain('No gold');

    const minimal = composeDesignInstructions(
      { kind: 'dashboard', system: 'minimal' },
      DESIGN_TEXT
    );
    expect(minimal).toContain("Use only the Minimal design system's colours");
    expect(minimal).not.toContain('No gold');
  });

  it('keeps the Apache-2.0 attribution in what the agent reads', () => {
    expect(
      composeDesignInstructions(
        { kind: 'simple-deck', system: 'quewd' },
        DESIGN_TEXT
      )
    ).toContain('Open Design (Apache-2.0)');
  });

  it('has text for every kind and design system it offers', async () => {
    const text = await loadDesignText();
    for (const kind of DESIGN_KINDS) {
      expect(text.kinds[kind.id]?.skill.length).toBeGreaterThan(500);
      for (const system of DESIGN_SYSTEMS) {
        expect(text.systems[system.id]?.length).toBeGreaterThan(500);
        expect(
          composeDesignInstructions({ kind: kind.id, system: system.id }, text)
        ).toContain(`## Active design system: ${system.label}`);
      }
    }
  });
});

describe('parseDesignSelection', () => {
  it('reads a selection from route params', () => {
    expect(
      parseDesignSelection({
        designKind: 'mobile-app',
        designSystem: 'minimal',
      })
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
});

describe('designForComposerRequest', () => {
  const designParams = { designKind: 'dashboard', designSystem: 'quewd' };

  it('a new AI Design request arms the design', () => {
    expect(
      designForComposerRequest({
        fresh: true,
        params: designParams,
        recorded: undefined,
      })
    ).toEqual({ kind: 'dashboard', system: 'quewd' });
  });

  it('a new plain request ends an unsent design', () => {
    expect(
      designForComposerRequest({
        fresh: true,
        params: { draft: 'hi' },
        recorded: { kind: 'dashboard', system: 'quewd' },
      })
    ).toBeUndefined();
  });

  it('Back to an AI Design entry whose conversation was sent does not re-arm it', () => {
    expect(
      designForComposerRequest({
        fresh: false,
        params: designParams,
        recorded: undefined,
      })
    ).toBeUndefined();
  });

  it('Back to an entry keeps the picker choice it recorded', () => {
    expect(
      designForComposerRequest({
        fresh: false,
        params: designParams,
        recorded: { kind: 'simple-deck', system: 'minimal' },
      })
    ).toEqual({ kind: 'simple-deck', system: 'minimal' });
  });
});

describe('withDesignInstructions (must not break)', () => {
  it('an AI Design start reaches the agent with the design instructions', () => {
    const start = withDesignInstructions(
      { prompt: 'A pricing page for a video studio', botId: 'own-machine' },
      { kind: 'web-prototype', system: 'quewd' },
      DESIGN_TEXT
    );
    expect(start.prompt).toBe('A pricing page for a video studio');
    expect(start.botId).toBe('own-machine');
    expect(start.instructions).toContain('# Web Prototype Skill');
    expect(start.instructions).toContain('macro.documents.upload');
  });

  it('a plain chat start is sent exactly as the composer made it', () => {
    const plain = { prompt: 'hello', botId: 'own-machine' };
    expect(withDesignInstructions(plain, undefined, DESIGN_TEXT)).toBe(plain);
  });
});
