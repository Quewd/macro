import {
  $applyNodeReplacement,
  DecoratorNode,
  type DOMConversionMap,
  type EditorConfig,
  type EditorThemeClasses,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
  type Spread,
} from 'lexical';
import { type DecoratorComponent, getDecorator } from '../decoratorRegistry';
import { $applyIdFromSerialized } from '../plugins/nodeIdPlugin';

const VERSION = 1;

/**
 * The tag a composer writes when the person picks a tool for the assistant to
 * use (`/` or `@` menu). The payload is `{"id": ..., "name": ..., "kind": ...,
 * "appSlug"?: ...}`; the prompt composer turns every chip into a private
 * instruction to use exactly that tool.
 */
export const TOOL_MENTION_TAG = 'm-tool-mention';

/**
 * What a tagged tool is: one of the assistant's own tools (`builtin`, `id` is
 * the tool's name in the toolset), or a connected app or server (`app`, `id`
 * is the person's connector key).
 */
export const TOOL_MENTION_KINDS = ['builtin', 'app'] as const;

export type ToolMentionKind = (typeof TOOL_MENTION_KINDS)[number];

export type ToolMentionInfo = {
  /** Toolset name (`WebSearch`) or connector key (`app/gmail`). */
  id: string;
  /** Display name, e.g. `Web search`. */
  name: string;
  kind: ToolMentionKind;
  /** Catalog slug for an app's logo. */
  appSlug?: string;
};

export type SerializedToolMentionNode = Spread<
  ToolMentionInfo,
  SerializedLexicalNode
>;

export type ToolMentionDecoratorProps = ToolMentionInfo & {
  key: NodeKey;
  theme: EditorThemeClasses;
};

/** Tool names and connector keys: letters, digits, `/`, `_`, `-`, `.`, `:`. */
export function isToolMentionId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 200 &&
    /^[A-Za-z0-9][A-Za-z0-9/_.:-]*$/.test(value)
  );
}

export function isToolMentionKind(value: unknown): value is ToolMentionKind {
  return (TOOL_MENTION_KINDS as readonly unknown[]).includes(value);
}

/** The chip payload, or undefined when any field is malformed. */
export function parseToolMentionInfo(
  value: unknown
): ToolMentionInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { id, name, kind, appSlug } = value as Record<string, unknown>;
  if (!isToolMentionId(id) || !isToolMentionKind(kind)) return undefined;
  if (typeof name !== 'string' || !name.trim() || name.length > 200) {
    return undefined;
  }
  if (
    appSlug !== undefined &&
    (typeof appSlug !== 'string' || !/^[a-z0-9_-]+$/.test(appSlug))
  ) {
    return undefined;
  }
  return { id, name: name.trim(), kind, ...(appSlug ? { appSlug } : {}) };
}

/**
 * An inline chip naming one tool the person wants the assistant to use for
 * this message. It renders as the tool's icon and name, travels in the
 * message as `<m-tool-mention>`, and the prompt composer turns it into an
 * instruction naming that exact tool.
 */
export class ToolMentionNode extends DecoratorNode<
  DecoratorComponent<ToolMentionDecoratorProps> | undefined
> {
  __toolId: string;
  __name: string;
  __kind: ToolMentionKind;
  __appSlug: string | undefined;

  static getType() {
    return 'tool-mention';
  }

  isInline(): boolean {
    return true;
  }

  isKeyboardSelectable(): boolean {
    return true;
  }

  static clone(node: ToolMentionNode) {
    return new ToolMentionNode(
      {
        id: node.__toolId,
        name: node.__name,
        kind: node.__kind,
        appSlug: node.__appSlug,
      },
      node.__key
    );
  }

  constructor(info: ToolMentionInfo, key?: NodeKey) {
    super(key);
    this.__toolId = info.id;
    this.__name = info.name;
    this.__kind = info.kind;
    this.__appSlug = info.appSlug;
  }

  static importJSON(serializedNode: SerializedToolMentionNode) {
    // A damaged chip keeps its label but no id, so it names no tool.
    const info = parseToolMentionInfo(serializedNode) ?? {
      id: '',
      name: serializedNode.name || 'Tool',
      kind: 'builtin' as const,
    };
    const node = $createToolMentionNode(info);
    $applyIdFromSerialized(node, serializedNode);
    return node;
  }

  exportJSON(): SerializedToolMentionNode {
    return {
      ...super.exportJSON(),
      ...this.getInfo(),
      type: ToolMentionNode.getType(),
      version: VERSION,
    };
  }

  getInfo(): ToolMentionInfo {
    return {
      id: this.__toolId,
      name: this.__name,
      kind: this.__kind,
      ...(this.__appSlug ? { appSlug: this.__appSlug } : {}),
    };
  }

  createDOM(_config: EditorConfig): HTMLElement {
    const span = document.createElement('span');
    span.setAttribute('data-tool-mention', this.__toolId);
    return span;
  }

  updateDOM(_prevNode: ToolMentionNode, _dom: HTMLElement): boolean {
    return false;
  }

  /** Chips arrive only through the menus and the transformer, never a paste. */
  static importDOM(): DOMConversionMap<HTMLElement> | null {
    return null;
  }

  exportDOM() {
    const element = document.createElement('span');
    element.setAttribute('data-tool-mention', this.__toolId);
    element.textContent = this.getTextContent();
    return { element };
  }

  getTextContent(): string {
    return this.__name;
  }

  getToolId(): string {
    return this.__toolId;
  }

  getName(): string {
    return this.__name;
  }

  getKind(): ToolMentionKind {
    return this.__kind;
  }

  decorate(_: LexicalEditor, config: EditorConfig) {
    const decorator = getDecorator<ToolMentionDecoratorProps>(ToolMentionNode);
    if (decorator) {
      return () =>
        decorator({
          ...this.getInfo(),
          key: this.getKey(),
          theme: config.theme,
        });
    }
  }
}

export function $createToolMentionNode(info: ToolMentionInfo): ToolMentionNode {
  return $applyNodeReplacement(new ToolMentionNode(info));
}

export function $isToolMentionNode(
  node: ToolMentionNode | LexicalNode | null | undefined
): node is ToolMentionNode {
  return node instanceof ToolMentionNode;
}

/** The `<m-tool-mention>` markdown for a chip. */
export function toolMentionMarkdown(info: ToolMentionInfo): string {
  return `<${TOOL_MENTION_TAG}>${JSON.stringify(info)}</${TOOL_MENTION_TAG}>`;
}
