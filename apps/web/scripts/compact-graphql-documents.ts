import { isDeepStrictEqual } from 'node:util';
import { type DocumentNode, print, stripIgnoredCharacters } from 'graphql';
import { parseDocumentDefinitions } from '../src/lib/service-clients/service-storage/graphql/lazy-document';

/**
 * One generated document per line:
 * `export const XDocument = {"kind":"Document",...} as unknown as DocumentNode<...>;`
 */
const DOCUMENT_LINE =
  /^export const ([\w$]+) = (\{"kind":"Document".*\}) as unknown as (DocumentNode<.*>);$/gm;

export type CompactResult = {
  code: string;
  /** Documents replaced by a lazy, minified copy. */
  compacted: number;
  /** Documents left as literals because their round trip differed. */
  kept: string[];
};

/**
 * Rewrites graphql-codegen's document literals as minified GraphQL text that
 * `lazyDocument` parses on first use. Each fragment or operation is written
 * once and shared by the documents that include it (the literals repeat every
 * fragment in each document, which made the file 4 MB of startup JS).
 *
 * Every rewritten document is parsed back here and compared with its literal;
 * one that differs in any key stays a literal, so the app sees the same AST.
 */
export function compactGraphqlDocuments(
  code: string,
  lazyDocumentImport: string
): CompactResult {
  const definitionIds = new Map<string, string>();
  const definitionConsts: string[] = [];
  const kept: string[] = [];
  let compacted = 0;

  const idFor = (text: string) => {
    let id = definitionIds.get(text);
    if (!id) {
      id = `__gqlDefinition${definitionIds.size}`;
      definitionIds.set(text, id);
      definitionConsts.push(`const ${id} = ${JSON.stringify(text)};`);
    }
    return id;
  };

  const rewritten = code.replace(
    DOCUMENT_LINE,
    (line, name: string, literal: string, type: string) => {
      const document = JSON.parse(literal) as DocumentNode;
      const texts = document.definitions.map((definition) =>
        stripIgnoredCharacters(print(definition))
      );
      const roundTrip = parseDocumentDefinitions(texts);
      if (!isDeepStrictEqual(roundTrip, document.definitions)) {
        kept.push(name);
        return line;
      }
      compacted += 1;
      const ids = texts.map(idFor).join(', ');
      return `export const ${name} = /* @__PURE__ */ __lazyDocument([${ids}]) as unknown as ${type};`;
    }
  );

  if (compacted === 0) return { code, compacted, kept };
  return {
    code: [
      `import { lazyDocument as __lazyDocument } from ${JSON.stringify(lazyDocumentImport)};`,
      ...definitionConsts,
      rewritten,
    ].join('\n'),
    compacted,
    kept,
  };
}
