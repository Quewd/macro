import { type DefinitionNode, type DocumentNode, parse } from 'graphql';

/**
 * Drops what the codegen document literals never carry: locations, unset
 * fields and empty lists. A parsed document then equals the literal it
 * replaces, key for key.
 */
function codegenShape(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(codegenShape);
  if (node === null || typeof node !== 'object') return node;
  const shaped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || value === undefined) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    shaped[key] = codegenShape(value);
  }
  return shaped;
}

/** Parses minified GraphQL definitions into the codegen document shape. */
export function parseDocumentDefinitions(
  definitions: readonly string[]
): DefinitionNode[] {
  const parsed = parse(definitions.join(' '), { noLocation: true });
  return (codegenShape(parsed) as DocumentNode).definitions as DefinitionNode[];
}

/**
 * A GraphQL document built from its minified definitions on first read.
 *
 * Production builds replace the generated document literals (4 MB of AST JSON
 * the app loaded at startup) with these (see `compactGraphqlDocuments` in
 * `scripts/compact-graphql-documents.ts`). A document parses only when
 * something first reads its `definitions`, so documents a session never runs
 * cost nothing.
 */
export function lazyDocument(definitions: readonly string[]): DocumentNode {
  let parsed: readonly DefinitionNode[] | undefined;
  const document = { kind: 'Document' } as DocumentNode;
  Object.defineProperty(document, 'definitions', {
    enumerable: true,
    configurable: true,
    get: () => {
      parsed ??= parseDocumentDefinitions(definitions);
      return parsed;
    },
  });
  return document;
}
