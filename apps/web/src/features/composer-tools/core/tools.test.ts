import { describe, expect, it } from 'vitest';
import {
  appTools,
  type BuiltinNameKey,
  builtinTools,
  filterTools,
  type ToolConnector,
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

const connector = (
  key: string,
  status: ToolConnector['status'],
  extra: Partial<ToolConnector> = {}
): ToolConnector => ({
  key,
  name: key.split('/')[1] ?? key,
  status,
  mcp: true,
  connectable: true,
  target: { type: 'app', slug: key.split('/')[1] ?? key },
  ...extra,
});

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

describe('app tools', () => {
  it('lists connected apps with tools, then apps still to connect, last', () => {
    const tools = appTools([
      connector('app/higgsfield', 'notConnected'),
      connector('app/gmail', 'connected'),
      connector('app/slack', 'needsReauth'),
      connector('app/notion', 'disabled'),
      connector('app/drive', 'connected', { mcp: false }),
      connector('server/abc', 'connected', { target: { type: 'server' } }),
    ]);
    expect(tools.map((tool) => `${tool.kind}:${tool.id}`)).toEqual([
      'app:app/gmail',
      'app:server/abc',
      'connect:app/higgsfield',
      'connect:app/slack',
    ]);
  });

  it('never lists an app the person cannot connect from here', () => {
    expect(
      appTools([connector('app/x', 'notConnected', { connectable: false })])
    ).toEqual([]);
  });
});

describe('picking a tool', () => {
  it('tags built-ins by their toolset name and apps by the person’s own connector key', () => {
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
    const [gmail] = appTools([connector('app/gmail', 'connected')]);
    expect(gmail && toolMentionFor(gmail, translate)).toEqual({
      id: 'app/gmail',
      name: 'gmail',
      kind: 'app',
      appSlug: 'gmail',
    });
  });

  it('makes no chip for Design or Connect, which act instead', () => {
    const [design] = builtinTools({
      runtime: 'quewd',
      imageAvailable: false,
      designAvailable: true,
    });
    const [connect] = appTools([connector('app/x', 'notConnected')]);
    expect(design && toolMentionFor(design, translate)).toBeUndefined();
    expect(connect && toolMentionFor(connect, translate)).toBeUndefined();
  });

  it('filters by every typed word, keeping list order', () => {
    const tools = [
      ...builtinTools({
        runtime: 'quewd',
        imageAvailable: false,
        designAvailable: false,
      }),
      ...appTools([connector('app/gmail', 'connected')]),
    ];
    expect(filterTools(tools, 'web', translate).map((tool) => tool.id)).toEqual(
      ['WebSearch', 'WebFetch']
    );
    expect(
      filterTools(tools, 'read page', translate).map((tool) => tool.id)
    ).toEqual(['WebFetch']);
    expect(
      filterTools(tools, 'gmail', translate).map((tool) => tool.id)
    ).toEqual(['app/gmail']);
  });
});
