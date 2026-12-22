import { describe, expect, it } from 'vitest';
import {
  type BuiltinNameKey,
  builtinTools,
  filterTools,
  imageMakersAvailable,
  toolMentionFor,
} from './tools';

const NAMES: Record<BuiltinNameKey, string> = {
  'composerTools.webSearch': 'Web search',
  'composerTools.webFetch': 'Read a web page',
  'composerTools.createDocument': 'Create a document',
  'composerTools.runCode': 'Run code',
  'composerTools.createImage': 'Create image',
  'composerTools.design': 'Design',
};
const translate = (key: BuiltinNameKey) => NAMES[key];

describe('built-in tools', () => {
  it('lists Create image and Design only when this box can really use them', () => {
    const ids = (imageAvailable: boolean, designAvailable: boolean) =>
      builtinTools({ runtime: 'quewd', imageAvailable, designAvailable }).map(
        (tool) => tool.id
      );
    expect(ids(false, false)).toEqual([
      'WebSearch',
      'WebFetch',
      'CreateDocument',
      'ExecuteCode',
    ]);
    expect(ids(true, true).slice(0, 2)).toEqual(['GenerateImage', 'design']);
  });

  it('offers Claude Code only the web tools it has itself', () => {
    expect(
      builtinTools({
        runtime: 'claude-code',
        imageAvailable: true,
        designAvailable: true,
      }).map((tool) => tool.id)
    ).toEqual(['WebSearch', 'WebFetch']);
  });

  it('promises no built-in tool to another or unknown agent', () => {
    expect(
      builtinTools({
        runtime: 'other',
        imageAvailable: true,
        designAvailable: true,
      })
    ).toEqual([]);
  });
});

describe('image makers', () => {
  it('offers Create image only when a maker can run', () => {
    expect(
      imageMakersAvailable([
        { id: 'nano-banana', available: false, reason: 'no key' },
        { id: 'gpt-image', available: true },
      ])
    ).toBe(true);
    expect(
      imageMakersAvailable([{ id: 'nano-banana', available: false }])
    ).toBe(false);
    expect(imageMakersAvailable([])).toBe(false);
    expect(imageMakersAvailable({ error: 'not found' })).toBe(false);
  });
});

describe('picking a tool', () => {
  it('tags built-ins by their toolset name', () => {
    const [search] = builtinTools({
      runtime: 'quewd',
      imageAvailable: false,
      designAvailable: false,
    });
    expect(search && toolMentionFor(search, translate)).toEqual({
      id: 'WebSearch',
      name: 'Web search',
      kind: 'builtin',
    });
  });

  it('makes no chip for Design, which acts instead', () => {
    const [design] = builtinTools({
      runtime: 'quewd',
      imageAvailable: false,
      designAvailable: true,
    });
    expect(design && toolMentionFor(design, translate)).toBeUndefined();
  });

  it('filters by every typed word, keeping list order', () => {
    const tools = builtinTools({
      runtime: 'quewd',
      imageAvailable: false,
      designAvailable: false,
    });
    expect(filterTools(tools, 'web', translate).map((tool) => tool.id)).toEqual(
      ['WebSearch', 'WebFetch']
    );
    expect(
      filterTools(tools, 'read page', translate).map((tool) => tool.id)
    ).toEqual(['WebFetch']);
  });
});
