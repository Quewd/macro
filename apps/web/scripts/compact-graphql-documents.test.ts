import { describe, expect, it } from 'vitest';
import * as generated from '../src/lib/service-clients/service-storage/graphql/generated/graphql';
import { lazyDocument } from '../src/lib/service-clients/service-storage/graphql/lazy-document';
import { compactGraphqlDocuments } from './compact-graphql-documents';

type GeneratedDocument = { kind: 'Document'; definitions: unknown[] };

function isDocument(value: unknown): value is GeneratedDocument {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { kind?: unknown }).kind === 'Document'
  );
}

const DOCUMENTS = Object.entries(generated).filter(
  (entry): entry is [string, GeneratedDocument] => isDocument(entry[1])
);

/** The generated module's document lines, as the build plugin sees them. */
function generatedSource(): string {
  return DOCUMENTS.map(
    ([name, document]) =>
      `export const ${name} = ${JSON.stringify(document)} as unknown as DocumentNode<X, Y>;`
  ).join('\n');
}

/** Evaluates the rewritten lines' `__lazyDocument([...])` calls. */
function compactedDocuments(code: string): Map<string, GeneratedDocument> {
  const constants = new Map<string, string>();
  for (const match of code.matchAll(/^const (__gqlDefinition\d+) = (.*);$/gm)) {
    constants.set(match[1], JSON.parse(match[2]) as string);
  }
  const documents = new Map<string, GeneratedDocument>();
  for (const match of code.matchAll(
    /^export const (\w+) = \/\* @__PURE__ \*\/ __lazyDocument\(\[(.*)\]\)/gm
  )) {
    const texts = match[2].split(', ').map((id) => constants.get(id) ?? '');
    documents.set(match[1], lazyDocument(texts) as GeneratedDocument);
  }
  return documents;
}

describe('compactGraphqlDocuments', () => {
  it('rewrites every generated document into one that reads back identical', () => {
    expect(DOCUMENTS.length).toBeGreaterThan(100);
    const source = generatedSource();
    const result = compactGraphqlDocuments(source, '../lazy-document');

    expect(result.kept).toEqual([]);
    expect(result.compacted).toBe(DOCUMENTS.length);
    expect(result.code.length).toBeLessThan(source.length / 10);

    const compacted = compactedDocuments(result.code);
    expect(compacted.size).toBe(DOCUMENTS.length);
    for (const [name, document] of DOCUMENTS) {
      expect(JSON.parse(JSON.stringify(compacted.get(name))), name).toEqual(
        document
      );
    }
  });

  it('keeps a document whose text would parse differently', () => {
    // A field node with an empty arguments list: the minified text drops it.
    const odd = {
      kind: 'Document',
      definitions: [
        {
          kind: 'OperationDefinition',
          operation: 'query',
          selectionSet: {
            kind: 'SelectionSet',
            selections: [
              {
                kind: 'Field',
                name: { kind: 'Name', value: 'id' },
                arguments: [],
              },
            ],
          },
        },
      ],
    };
    const line = `export const OddDocument = ${JSON.stringify(odd)} as unknown as DocumentNode<X, Y>;`;

    const result = compactGraphqlDocuments(line, '../lazy-document');

    expect(result.kept).toEqual(['OddDocument']);
    expect(result.code).toBe(line);
  });

  it('parses a lazy document once, on first read', () => {
    const document = lazyDocument(['query A{a}']);
    const first = document.definitions;

    expect(document.kind).toBe('Document');
    expect(document.definitions).toBe(first);
    expect(first).toEqual([
      {
        kind: 'OperationDefinition',
        operation: 'query',
        name: { kind: 'Name', value: 'A' },
        selectionSet: {
          kind: 'SelectionSet',
          selections: [{ kind: 'Field', name: { kind: 'Name', value: 'a' } }],
        },
      },
    ]);
  });
});
