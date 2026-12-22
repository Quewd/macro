import type { ToolMentionInfo } from '@quewd/lexical-core';

/**
 * Which runtime answers the message box. `quewd` is Quewd's own agent (the
 * built-in model or an own-key model): it has every Quewd tool. `claude-code`
 * is a paired Claude Code, whose own web tools have the same names. `other` is
 * any other paired agent, or one not known yet: no built-in tool is promised.
 */
export type ComposerRuntime = 'quewd' | 'claude-code' | 'other';

/** What a composer can offer beyond the always-on tools. */
export type ComposerToolsOptions = {
  runtime: ComposerRuntime;
  /** The server can make images for this person's picked model. */
  imageAvailable: boolean;
  /** This box can start a conversation in AI Design mode. */
  designAvailable: boolean;
};

/** The built-in tool ids, as the agent's toolset names them. */
export const BUILTIN_TOOL_IDS = {
  webSearch: 'WebSearch',
  webFetch: 'WebFetch',
  createDocument: 'CreateDocument',
  runCode: 'ExecuteCode',
  createImage: 'GenerateImage',
} as const;

/** The id of the Design entry, which switches the box into AI Design. */
export const DESIGN_TOOL_ID = 'design';

export type BuiltinIcon =
  | 'search'
  | 'globe'
  | 'document'
  | 'code'
  | 'image'
  | 'design';

/** One entry in the tools list: a built-in tool, or Design, which acts. */
export type ComposerTool = {
  kind: 'builtin';
  /** Toolset name; for Design, `design`. */
  id: string;
  /** i18n key of its name. */
  nameKey: BuiltinNameKey;
  icon: BuiltinIcon;
  /** Picking it changes the box (Design) instead of tagging a tool. */
  action?: 'design';
};

export type BuiltinNameKey =
  | 'composerTools.webSearch'
  | 'composerTools.webFetch'
  | 'composerTools.createDocument'
  | 'composerTools.runCode'
  | 'composerTools.createImage'
  | 'composerTools.design';

type Builtin = ComposerTool;

const WEB_SEARCH: Builtin = {
  kind: 'builtin',
  id: BUILTIN_TOOL_IDS.webSearch,
  nameKey: 'composerTools.webSearch',
  icon: 'search',
};
const WEB_FETCH: Builtin = {
  kind: 'builtin',
  id: BUILTIN_TOOL_IDS.webFetch,
  nameKey: 'composerTools.webFetch',
  icon: 'globe',
};
const CREATE_IMAGE: Builtin = {
  kind: 'builtin',
  id: BUILTIN_TOOL_IDS.createImage,
  nameKey: 'composerTools.createImage',
  icon: 'image',
};
const DESIGN: Builtin = {
  kind: 'builtin',
  id: DESIGN_TOOL_ID,
  nameKey: 'composerTools.design',
  icon: 'design',
  action: 'design',
};
const CREATE_DOCUMENT: Builtin = {
  kind: 'builtin',
  id: BUILTIN_TOOL_IDS.createDocument,
  nameKey: 'composerTools.createDocument',
  icon: 'document',
};
const RUN_CODE: Builtin = {
  kind: 'builtin',
  id: BUILTIN_TOOL_IDS.runCode,
  nameKey: 'composerTools.runCode',
  icon: 'code',
};

/**
 * The built-in tools this box can really use, most asked for first. Claude
 * Code gets only the web tools, which it has under the same names; any other
 * paired agent gets none.
 */
export function builtinTools(options: ComposerToolsOptions): Builtin[] {
  if (options.runtime === 'other') return [];
  if (options.runtime === 'claude-code') return [WEB_SEARCH, WEB_FETCH];
  return [
    ...(options.imageAvailable ? [CREATE_IMAGE] : []),
    ...(options.designAvailable ? [DESIGN] : []),
    WEB_SEARCH,
    WEB_FETCH,
    CREATE_DOCUMENT,
    RUN_CODE,
  ];
}

/** One image maker as `GET /images/makers` lists it. */
export type ImageMaker = { id: string; available: boolean };

/** Create image is offered when at least one maker can run for this person. */
export function imageMakersAvailable(makers: unknown): boolean {
  if (!Array.isArray(makers)) return false;
  return makers.some(
    (maker) =>
      typeof maker === 'object' &&
      maker !== null &&
      (maker as Partial<ImageMaker>).available === true
  );
}

/** The entry's display name. */
export function toolName(
  tool: ComposerTool,
  translate: (key: BuiltinNameKey) => string
): string {
  return translate(tool.nameKey);
}

/** Entries whose name contains every word of `term`, in list order. */
export function filterTools(
  tools: readonly ComposerTool[],
  term: string,
  translate: (key: BuiltinNameKey) => string
): ComposerTool[] {
  const words = term.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...tools];
  return tools.filter((tool) => {
    const name = `${toolName(tool, translate)} ${tool.id}`.toLowerCase();
    return words.every((word) => name.includes(word));
  });
}

/**
 * The chip a picked entry becomes, or undefined for Design, which switches
 * the box instead of tagging a tool.
 */
export function toolMentionFor(
  tool: ComposerTool,
  translate: (key: BuiltinNameKey) => string
): ToolMentionInfo | undefined {
  if (tool.action) return undefined;
  return { id: tool.id, name: translate(tool.nameKey), kind: 'builtin' };
}

/** Quewd's own agent with no image maker and no Design: the safe default. */
export const DEFAULT_COMPOSER_TOOLS: { runtime: () => ComposerRuntime } = {
  runtime: () => 'quewd',
};
